import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Modal, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Video, { SelectedTrackType, TextTrackType, ViewType } from 'react-native-video';
import type { ISO639_1 } from 'react-native-video';
import type { VideoRef } from 'react-native-video';
import { authorizePlayback, recordPlaybackProgress } from '../api/client';
import { createSessionFingerprint } from '../core/security/sessionStorage';
import { getCurrentViewingLocation, ViewingLocation } from '../core/location/viewingLocation';
import { COLORS } from '../theme/colors';

interface ProtectedVideoPlayerProps {
  episodeId: string;
  paused: boolean;
  startTime?: number;
  controls?: boolean;
  resizeMode?: 'contain' | 'cover';
  onDurationChange?: (duration: number) => void;
  shareViewingLocation: boolean;
  onPlaybackProgress?: (currentTime: number, duration: number) => void;
  onPlaybackEnded?: () => void;
}

export function ProtectedVideoPlayer({ episodeId, paused, startTime = 0, controls = true, resizeMode = 'contain', onDurationChange, shareViewingLocation, onPlaybackProgress, onPlaybackEnded }: ProtectedVideoPlayerProps) {
  const [stream, setStream] = useState<Awaited<ReturnType<typeof authorizePlayback>> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [trackPickerVisible, setTrackPickerVisible] = useState(false);
  const [selectedSubtitleIndex, setSelectedSubtitleIndex] = useState<number | null>(null);
  const [selectedDubIndex, setSelectedDubIndex] = useState<number | null>(null);
  const [trackNotice, setTrackNotice] = useState<string | null>(null);
  const player = useRef<VideoRef>(null);
  const dubbedAudioPlayer = useRef<VideoRef>(null);
  const duration = useRef(0);
  const mainCurrentTime = useRef(startTime);
  const dubCurrentTime = useRef(startTime);
  const lastDubSyncAt = useRef(0);
  const playbackProgress = useRef({
    episodeId,
    sessionUid: createSessionFingerprint(),
    lastTime: null as number | null,
    pendingSeconds: 0,
    positionSeconds: 0,
    completed: false,
    location: null as ViewingLocation | null,
  });

  const flushProgress = useCallback((completed = false, finalPosition?: number) => {
    const session = playbackProgress.current;
    const seconds = Math.min(60, Math.floor(session.pendingSeconds));
    session.completed ||= completed;
    if (seconds < 1 && !session.completed) return;
    session.pendingSeconds -= seconds;
    if (typeof finalPosition === 'number') session.positionSeconds = Math.floor(finalPosition);
    const completionForRequest = session.completed;
    recordPlaybackProgress(
      episodeId,
      session.sessionUid,
      seconds,
      session.positionSeconds,
      duration.current > 0 ? Math.floor(duration.current) : null,
      completionForRequest,
      session.location,
    ).then(() => {
      if (completionForRequest) session.completed = false;
    }).catch((reportError: unknown) => {
      session.pendingSeconds += seconds;
      session.completed ||= completionForRequest;
      console.warn('Playback analytics could not be recorded.', reportError);
    });
  }, [episodeId]);

  useEffect(() => {
    const session = {
      episodeId,
      sessionUid: createSessionFingerprint(),
      lastTime: null as number | null,
      pendingSeconds: 0,
      positionSeconds: 0,
      completed: false,
      location: null as ViewingLocation | null,
    };
    duration.current = 0;
    playbackProgress.current = session;
    return () => {
      flushProgress();
    };
  }, [episodeId, flushProgress]);

  useEffect(() => {
    if (!shareViewingLocation || paused) return;
    let active = true;
    getCurrentViewingLocation().then((location) => {
      if (active && location) playbackProgress.current.location = location;
    });
    return () => { active = false; };
  }, [episodeId, paused, shareViewingLocation]);

  function trackProgress(currentTime: number) {
    const session = playbackProgress.current;
    session.positionSeconds = Math.floor(currentTime);
    if (session.lastTime !== null) {
      const elapsed = currentTime - session.lastTime;
      if (elapsed > 0 && elapsed <= 10) session.pendingSeconds += elapsed;
      if (session.pendingSeconds >= 15 || session.completed) flushProgress();
    }
    session.lastTime = currentTime;
  }

  useEffect(() => {
    let active = true;
    setStream(null);
    setError(null);
    setSelectedSubtitleIndex(null);
    setSelectedDubIndex(null);
    setTrackPickerVisible(false);
    mainCurrentTime.current = startTime;
    dubCurrentTime.current = startTime;
    authorizePlayback(episodeId).then((response) => active && setStream(response)).catch((requestError) => active && setError(requestError instanceof Error ? requestError.message : 'Unable to authorize this stream.'));
    return () => { active = false; };
  }, [episodeId, startTime]);

  if (error) return <View style={styles.message}><Text style={styles.error}>{error}</Text></View>;
  if (!stream) return <View style={styles.message}><ActivityIndicator color={COLORS.cyan} /><Text style={styles.loading}>Authorizing stream...</Text></View>;

  if (!stream.manifestUrl || !/^https?:\/\//.test(stream.manifestUrl)) {
    return <View style={styles.message}><Text style={styles.error}>Playback failed. Check the media URL and try again.</Text></View>;
  }

  const selectedDub = selectedDubIndex === null ? null : stream.dubbedAudioTracks[selectedDubIndex] ?? null;
  const subtitles = stream.subtitleTracks.map((track) => ({
    title: track.language,
    language: LANGUAGE_CODES[track.language] ?? 'en',
    type: track.format === 'vtt' ? TextTrackType.VTT : TextTrackType.SUBRIP,
    uri: track.url,
  }));

  function selectDub(index: number | null) {
    setTrackNotice(null);
    setSelectedDubIndex(index);
    dubCurrentTime.current = mainCurrentTime.current;
    lastDubSyncAt.current = 0;
  }

  return <View style={styles.player}>
    <Video
      ref={player}
      source={{ uri: stream.manifestUrl, textTracks: subtitles }}
      selectedTextTrack={selectedSubtitleIndex === null ? { type: SelectedTrackType.DISABLED } : { type: SelectedTrackType.INDEX, value: selectedSubtitleIndex }}
      paused={paused}
      controls={controls}
      resizeMode={resizeMode}
      muted={!!selectedDub}
      volume={1}
      audioOutput="speaker"
      ignoreSilentSwitch="ignore"
      viewType={ViewType.TEXTURE}
      style={StyleSheet.absoluteFill}
      onLoad={({ duration: loadedDuration }) => {
        duration.current = loadedDuration;
        onDurationChange?.(loadedDuration);
        mainCurrentTime.current = startTime;
        if (startTime > 0) player.current?.seek(startTime);
      }}
      onProgress={({ currentTime }) => {
        mainCurrentTime.current = currentTime;
        trackProgress(currentTime);
        onPlaybackProgress?.(currentTime, duration.current);
        if (selectedDub && Math.abs(currentTime - dubCurrentTime.current) > 1.25 && Date.now() - lastDubSyncAt.current > 2000) {
          lastDubSyncAt.current = Date.now();
          dubbedAudioPlayer.current?.seek(currentTime);
        }
      }}
      onEnd={() => {
        flushProgress(true, duration.current);
        onPlaybackEnded?.();
      }}
      onError={() => setError('Playback failed. Check the media URL and try again.')}
    />
    {(stream.subtitleTracks.length > 0 || stream.dubbedAudioTracks.length > 0) && <View style={styles.trackControls}>
      {stream.subtitleTracks.length > 0 && <TouchableOpacity accessibilityRole="button" accessibilityLabel="Choose subtitle language" style={styles.trackButton} onPress={() => setTrackPickerVisible(true)}>
        <Text style={styles.trackButtonText}>CC {selectedSubtitleIndex === null ? '' : `· ${stream.subtitleTracks[selectedSubtitleIndex]?.language ?? ''}`}</Text>
      </TouchableOpacity>}
      {stream.dubbedAudioTracks.length > 0 && <TouchableOpacity accessibilityRole="button" accessibilityLabel="Choose dubbed audio language" style={styles.trackButton} onPress={() => setTrackPickerVisible(true)}>
        <Text style={styles.trackButtonText}>Audio {selectedDub ? `· ${selectedDub.language}` : '· Original'}</Text>
      </TouchableOpacity>}
    </View>}
    {selectedDub && <Video
      key={`${episodeId}-${selectedDubIndex}-${selectedDub.url}`}
      ref={dubbedAudioPlayer}
      source={{ uri: selectedDub.url }}
      paused={paused}
      controls={false}
      resizeMode="cover"
      muted={false}
      volume={1}
      audioOutput="speaker"
      ignoreSilentSwitch="ignore"
      viewType={ViewType.TEXTURE}
      style={styles.dubbedAudioPlayer}
      onLoad={() => {
        dubbedAudioPlayer.current?.seek(mainCurrentTime.current);
        dubCurrentTime.current = mainCurrentTime.current;
      }}
      onProgress={({ currentTime }) => { dubCurrentTime.current = currentTime; }}
      onError={() => {
        selectDub(null);
        setTrackNotice('This dubbed-audio file could not be played on this device.');
      }}
    />}
    <Modal visible={trackPickerVisible} transparent animationType="fade" onRequestClose={() => setTrackPickerVisible(false)}>
      <View style={styles.modalBackdrop}>
        <View style={styles.trackPicker}>
          <Text style={styles.modalTitle}>Playback languages</Text>
          {!!trackNotice && <Text style={styles.trackNotice}>{trackNotice}</Text>}
          {stream.subtitleTracks.length > 0 && <>
            <Text style={styles.trackSectionTitle}>Subtitles</Text>
            <TouchableOpacity style={styles.trackOption} onPress={() => { setSelectedSubtitleIndex(null); setTrackPickerVisible(false); }}>
              <Text style={styles.trackOptionText}>Off</Text>{selectedSubtitleIndex === null && <Text style={styles.trackSelected}>✓</Text>}
            </TouchableOpacity>
            {stream.subtitleTracks.map((track, index) => <TouchableOpacity key={`${track.language}-${track.url}`} style={styles.trackOption} onPress={() => { setSelectedSubtitleIndex(index); setTrackPickerVisible(false); }}>
              <Text style={styles.trackOptionText}>{track.language}</Text>{selectedSubtitleIndex === index && <Text style={styles.trackSelected}>✓</Text>}
            </TouchableOpacity>)}
          </>}
          {stream.dubbedAudioTracks.length > 0 && <>
            <Text style={styles.trackSectionTitle}>Audio</Text>
            <TouchableOpacity style={styles.trackOption} onPress={() => { selectDub(null); setTrackPickerVisible(false); }}>
              <Text style={styles.trackOptionText}>Original</Text>{selectedDubIndex === null && <Text style={styles.trackSelected}>✓</Text>}
            </TouchableOpacity>
            {stream.dubbedAudioTracks.map((track, index) => <TouchableOpacity key={`${track.language}-${track.url}`} style={styles.trackOption} onPress={() => { selectDub(index); setTrackPickerVisible(false); }}>
              <Text style={styles.trackOptionText}>{track.language}</Text>{selectedDubIndex === index && <Text style={styles.trackSelected}>✓</Text>}
            </TouchableOpacity>)}
          </>}
          <TouchableOpacity style={styles.closeButton} onPress={() => setTrackPickerVisible(false)}><Text style={styles.closeButtonText}>Done</Text></TouchableOpacity>
        </View>
      </View>
    </Modal>
  </View>;
}

const LANGUAGE_CODES: Record<string, ISO639_1> = {
  Malay: 'ms', English: 'en', Mandarin: 'zh', Tamil: 'ta', Indonesian: 'id', Japanese: 'ja', Korean: 'ko', Thai: 'th',
};

const styles = StyleSheet.create({
  player: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },
  message: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.bg },
  loading: { color: COLORS.textMuted, marginTop: 8 },
  error: { color: '#f5a6a8' },
  trackControls: { position: 'absolute', top: 42, right: 12, zIndex: 2, gap: 8 },
  trackButton: { backgroundColor: 'rgba(4, 10, 22, 0.82)', borderColor: 'rgba(255,255,255,0.28)', borderWidth: 1, borderRadius: 18, paddingHorizontal: 12, paddingVertical: 8 },
  trackButtonText: { color: '#fff', fontSize: 12, fontWeight: '700' },
  dubbedAudioPlayer: { position: 'absolute', width: 1, height: 1, opacity: 0 },
  modalBackdrop: { flex: 1, justifyContent: 'center', padding: 24, backgroundColor: 'rgba(0,0,0,0.72)' },
  trackPicker: { maxHeight: '85%', backgroundColor: COLORS.bg, borderWidth: 1, borderColor: COLORS.cardBorder, borderRadius: 14, padding: 18 },
  modalTitle: { color: COLORS.textLight, fontSize: 17, fontWeight: '800', marginBottom: 8 },
  trackSectionTitle: { color: COLORS.cyan, fontSize: 13, fontWeight: '800', marginTop: 12, marginBottom: 4 },
  trackOption: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderBottomWidth: 1, borderBottomColor: COLORS.cardBorder, paddingHorizontal: 6 },
  trackOptionText: { color: COLORS.textLight, fontSize: 14 },
  trackSelected: { color: COLORS.cyan, fontSize: 16, fontWeight: '900' },
  trackNotice: { color: '#f5a6a8', fontSize: 12, marginTop: 4 },
  closeButton: { alignItems: 'center', paddingVertical: 12, marginTop: 12, borderRadius: 8, borderWidth: 1, borderColor: COLORS.cardBorder },
  closeButtonText: { color: COLORS.cyan, fontSize: 14, fontWeight: '800' },
});
