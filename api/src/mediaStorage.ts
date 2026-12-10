import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdir, stat, unlink } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { Transform, type Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { getSignedUrl as getCloudFrontSignedUrl } from '@aws-sdk/cloudfront-signer';
import { DeleteObjectCommand, HeadObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl as getS3SignedUrl } from '@aws-sdk/s3-request-presigner';
import { config } from './config.js';

let s3Client: S3Client | undefined;
const apiDirectory = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const uploadDirectory = resolve(apiDirectory, config.MEDIA_LOCAL_DIR);
const uploadLifetimeSeconds = 600;

interface LocalUploadClaims {
  key: string;
  contentType: string;
  contentLength: number;
  expiresAt: number;
}

function unavailable(message: string) {
  return Object.assign(new Error(message), { statusCode: 503 });
}

function getStorageConfig() {
  if (!config.AWS_REGION || !config.AWS_S3_BUCKET) {
    throw unavailable('AWS media storage is not configured. Set AWS_REGION and AWS_S3_BUCKET.');
  }
  // The SDK's default checksum behavior adds an empty CRC32 checksum to
  // presigned PutObject URLs. Browser uploads then send a non-empty body that
  // cannot match that checksum, so presigned PUTs are rejected by S3.
  s3Client ??= new S3Client({ region: config.AWS_REGION, requestChecksumCalculation: 'WHEN_REQUIRED' });
  return { client: s3Client, bucket: config.AWS_S3_BUCKET };
}

export function getMediaStorageDirectory() {
  return uploadDirectory;
}

function getPublicBaseUrl() {
  const rawBase = config.PUBLIC_API_URL ? config.PUBLIC_API_URL.replace(/\/$/, '') : `http://localhost:${config.PORT}`;
  if (config.NODE_ENV !== 'development') return rawBase;
  return rawBase.replace('localhost', '10.0.2.2').replace('127.0.0.1', '10.0.2.2');
}

function createLocalUploadUrl(key: string, contentType: string, contentLength: number) {
  const payload = Buffer.from(JSON.stringify({
    key,
    contentType,
    contentLength,
    expiresAt: Math.floor(Date.now() / 1000) + uploadLifetimeSeconds,
  } satisfies LocalUploadClaims)).toString('base64url');
  const signature = createHmac('sha256', config.JWT_SECRET).update(payload).digest('base64url');
  const baseUrl = getPublicBaseUrl();
  return `${baseUrl}/api/v1/media/local/${payload}.${signature}`;
}

function readLocalUploadToken(token: string): LocalUploadClaims {
  const separator = token.lastIndexOf('.');
  if (separator < 1) throw Object.assign(new Error('The upload URL is invalid.'), { statusCode: 403 });
  const payload = token.slice(0, separator);
  const suppliedSignature = Buffer.from(token.slice(separator + 1), 'base64url');
  const expectedSignature = createHmac('sha256', config.JWT_SECRET).update(payload).digest();
  if (suppliedSignature.length !== expectedSignature.length || !timingSafeEqual(suppliedSignature, expectedSignature)) {
    throw Object.assign(new Error('The upload URL is invalid.'), { statusCode: 403 });
  }
  let claims: LocalUploadClaims;
  try {
    claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as LocalUploadClaims;
  } catch {
    throw Object.assign(new Error('The upload URL is invalid.'), { statusCode: 403 });
  }
  if (!claims.key || claims.key.includes('..') || !Number.isSafeInteger(claims.contentLength) || claims.contentLength < 1 || claims.expiresAt <= Date.now() / 1000) {
    throw Object.assign(new Error('The upload URL has expired or is invalid.'), { statusCode: 403 });
  }
  return claims;
}

function hasValidFileSignature(contentType: string, prefix: Buffer) {
  if (contentType === 'image/jpeg') return prefix.length >= 3 && prefix[0] === 0xff && prefix[1] === 0xd8 && prefix[2] === 0xff;
  if (contentType === 'image/png') return prefix.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  if (contentType === 'image/webp') return prefix.length >= 12 && prefix.toString('ascii', 0, 4) === 'RIFF' && prefix.toString('ascii', 8, 12) === 'WEBP';
  if (contentType === 'video/mp4') return prefix.length >= 8 && prefix.toString('ascii', 4, 8) === 'ftyp';
  if (contentType === 'audio/mp4') return prefix.length >= 8 && prefix.toString('ascii', 4, 8) === 'ftyp';
  if (contentType === 'audio/mpeg' || contentType === 'audio/aac') {
    return prefix.toString('ascii', 0, 3) === 'ID3' || (prefix.length >= 2 && prefix[0] === 0xff && (prefix[1] & 0xe0) === 0xe0);
  }
  if (contentType === 'audio/wav') return prefix.length >= 12 && prefix.toString('ascii', 0, 4) === 'RIFF' && prefix.toString('ascii', 8, 12) === 'WAVE';
  const text = prefix.toString('utf8').replace(/^\uFEFF/, '').trimStart();
  if (contentType === 'text/vtt') return text.startsWith('WEBVTT');
  if (contentType === 'application/x-subrip') return /^\d+\s*\r?\n\d{2}:\d{2}:\d{2}[,.]\d{3}\s*-->/.test(text);
  return false;
}

export async function storeLocalUpload(token: string, request: Readable, contentType: string, declaredLength: string | undefined) {
  const claims = readLocalUploadToken(token);
  if (contentType !== claims.contentType || (declaredLength && Number(declaredLength) !== claims.contentLength)) {
    request.resume();
    throw Object.assign(new Error('The uploaded file type or size does not match the upload request.'), { statusCode: 400 });
  }
  const maximumBytes = claims.key.includes('/poster/')
    ? 10 * 1024 * 1024
    : claims.key.includes('/tracks/subtitles/')
      ? 2 * 1024 * 1024
      : claims.key.includes('/tracks/audio/')
        ? 250 * 1024 * 1024
        : config.MEDIA_UPLOAD_MAX_BYTES;
  if (claims.contentLength > maximumBytes) {
    request.resume();
    throw Object.assign(new Error('The uploaded file exceeds the configured size limit.'), { statusCode: 413 });
  }
  const destination = resolve(uploadDirectory, claims.key);
  if (!destination.startsWith(`${uploadDirectory}/`) && !destination.startsWith(`${uploadDirectory}\\`)) {
    request.resume();
    throw Object.assign(new Error('The upload destination is invalid.'), { statusCode: 403 });
  }
  await mkdir(dirname(destination), { recursive: true });
  let receivedBytes = 0;
  let prefix = Buffer.alloc(0);
  const limiter = new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      receivedBytes += chunk.length;
      if (receivedBytes > claims.contentLength || receivedBytes > maximumBytes) {
        callback(Object.assign(new Error('The uploaded file exceeds the requested size.'), { statusCode: 413 }));
        return;
      }
      if (prefix.length < 4096) prefix = Buffer.concat([prefix, chunk.subarray(0, 4096 - prefix.length)]);
      callback(null, chunk);
    },
  });
  const output = createWriteStream(destination, { flags: 'wx' });
  let ownsDestination = false;
  output.once('open', () => { ownsDestination = true; });
  try {
    await pipeline(request, limiter, output);
    if (receivedBytes !== claims.contentLength || !hasValidFileSignature(claims.contentType, prefix)) {
      throw Object.assign(new Error('Uploaded file type or size is not valid.'), { statusCode: 400 });
    }
  } catch (error) {
    if (ownsDestination) await unlink(destination).catch(() => undefined);
    throw error;
  }
}

async function verifyLocalUpload(key: string, prefix: string, maximumBytes: number) {
  if (!key.startsWith(prefix) || key.includes('..')) {
    throw Object.assign(new Error('The uploaded object does not belong to this upload request.'), { statusCode: 403 });
  }
  const filePath = resolve(uploadDirectory, key);
  const file = await stat(filePath).catch(() => null);
  if (!file?.isFile() || file.size < 1 || file.size > maximumBytes) {
    throw Object.assign(new Error('The uploaded object is missing or exceeds the upload limit.'), { statusCode: 400 });
  }
  return `${getPublicBaseUrl()}/uploads/${key.split('/').map(encodeURIComponent).join('/')}`;
}

export async function createCreatorUpload(userId: string, contentLength: number) {
  if (!Number.isSafeInteger(contentLength) || contentLength < 1 || contentLength > config.MEDIA_UPLOAD_MAX_BYTES) {
    throw Object.assign(new Error('The selected video exceeds the configured upload limit.'), { statusCode: 413 });
  }
  const key = `creators/${userId}/${randomUUID()}.mp4`;
  if (config.MEDIA_STORAGE_DRIVER === 'local') {
    return { uploadUrl: createLocalUploadUrl(key, 'video/mp4', contentLength), objectKey: key, contentType: 'video/mp4', expiresInSeconds: uploadLifetimeSeconds };
  }
  const { client, bucket } = getStorageConfig();
  const command = new PutObjectCommand({ Bucket: bucket, Key: key, ContentType: 'video/mp4' });
  const uploadUrl = await getS3SignedUrl(client, command, {
    expiresIn: 600,
    signableHeaders: new Set(['content-type']),
  });
  return { uploadUrl, objectKey: key, contentType: 'video/mp4', expiresInSeconds: 600 };
}

export async function createCreatorPosterUpload(userId: string, contentType: string, contentLength: number) {
  const allowedTypes = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' } as const;
  const extension = allowedTypes[contentType as keyof typeof allowedTypes];
  const maximumBytes = 10 * 1024 * 1024;
  if (!extension) throw Object.assign(new Error('Poster files must be JPEG, PNG, or WebP.'), { statusCode: 400 });
  if (!Number.isSafeInteger(contentLength) || contentLength < 1 || contentLength > maximumBytes) {
    throw Object.assign(new Error('Poster files must be no larger than 10 MB.'), { statusCode: 413 });
  }
  const key = `creators/${userId}/posters/${randomUUID()}.${extension}`;
  if (config.MEDIA_STORAGE_DRIVER === 'local') {
    return { uploadUrl: createLocalUploadUrl(key, contentType, contentLength), objectKey: key, contentType, expiresInSeconds: uploadLifetimeSeconds };
  }
  const { client, bucket } = getStorageConfig();
  const command = new PutObjectCommand({ Bucket: bucket, Key: key, ContentType: contentType, Metadata: { 'expected-size': String(contentLength) } });
  const uploadUrl = await getS3SignedUrl(client, command, { expiresIn: 600, signableHeaders: new Set(['content-type', 'x-amz-meta-expected-size']) });
  return { uploadUrl, objectKey: key, contentType, requiredHeaders: { 'x-amz-meta-expected-size': String(contentLength) }, expiresInSeconds: 600 };
}

export type CreatorTrackKind = 'subtitle' | 'dubbedAudio';
export type AdminUploadPurpose = 'poster' | 'media' | CreatorTrackKind;

const creatorTrackContentTypes: Record<CreatorTrackKind, Record<string, string>> = {
  subtitle: { 'text/vtt': 'vtt', 'application/x-subrip': 'srt' },
  dubbedAudio: { 'audio/mp4': 'm4a', 'audio/mpeg': 'mp3', 'audio/aac': 'aac', 'audio/wav': 'wav' },
};

const creatorTrackContentTypesByExtension: Record<CreatorTrackKind, Record<string, string>> = {
  subtitle: { vtt: 'text/vtt', srt: 'application/x-subrip' },
  dubbedAudio: { m4a: 'audio/mp4', mp3: 'audio/mpeg', aac: 'audio/aac', wav: 'audio/wav' },
};

function creatorTrackMaximumBytes(kind: CreatorTrackKind) {
  return kind === 'subtitle' ? 2 * 1024 * 1024 : 250 * 1024 * 1024;
}

export async function createCreatorTrackUpload(userId: string, kind: CreatorTrackKind, contentType: string, contentLength: number) {
  const extension = creatorTrackContentTypes[kind][contentType];
  if (!extension) {
    throw Object.assign(new Error(kind === 'subtitle'
      ? 'Subtitle files must be WebVTT (.vtt) or SubRip (.srt).'
      : 'Dubbed audio files must be M4A, MP3, AAC, or WAV.'), { statusCode: 400 });
  }
  const maximumBytes = creatorTrackMaximumBytes(kind);
  if (!Number.isSafeInteger(contentLength) || contentLength < 1 || contentLength > maximumBytes) {
    throw Object.assign(new Error(kind === 'subtitle'
      ? 'Subtitle files must be no larger than 2 MB.'
      : 'Dubbed audio files must be no larger than 250 MB.'), { statusCode: 413 });
  }
  const folder = kind === 'subtitle' ? 'subtitles' : 'audio';
  const key = `creators/${userId}/tracks/${folder}/${randomUUID()}.${extension}`;
  if (config.MEDIA_STORAGE_DRIVER === 'local') {
    return { uploadUrl: createLocalUploadUrl(key, contentType, contentLength), objectKey: key, contentType, expiresInSeconds: uploadLifetimeSeconds };
  }
  const { client, bucket } = getStorageConfig();
  const expectedSize = String(contentLength);
  const command = new PutObjectCommand({ Bucket: bucket, Key: key, ContentType: contentType, Metadata: { 'expected-size': expectedSize } });
  const requiredHeaders = { 'x-amz-meta-expected-size': expectedSize };
  const uploadUrl = await getS3SignedUrl(client, command, {
    expiresIn: 600,
    signableHeaders: new Set(['content-type', 'x-amz-meta-expected-size']),
  });
  return { uploadUrl, objectKey: key, contentType, requiredHeaders, expiresInSeconds: 600 };
}

export async function verifyCreatorTrackUpload(userId: string, kind: CreatorTrackKind, objectKey: string) {
  const folder = kind === 'subtitle' ? 'subtitles' : 'audio';
  const prefix = `creators/${userId}/tracks/${folder}/`;
  if (!objectKey.startsWith(prefix) || objectKey.includes('..')) {
    throw Object.assign(new Error('The uploaded track does not belong to this creator.'), { statusCode: 403 });
  }
  const extension = objectKey.split('.').pop()?.toLowerCase() ?? '';
  const expectedContentType = creatorTrackContentTypesByExtension[kind][extension];
  if (!expectedContentType) {
    throw Object.assign(new Error('The uploaded track file format is not supported.'), { statusCode: 400 });
  }
  const maximumBytes = creatorTrackMaximumBytes(kind);
  const mediaReference = config.MEDIA_STORAGE_DRIVER === 'local'
    ? await verifyLocalUpload(objectKey, prefix, maximumBytes)
    : await (async () => {
      const { client, bucket } = getStorageConfig();
      const result = await client.send(new HeadObjectCommand({ Bucket: bucket, Key: objectKey }));
      const expectedSize = Number(result.Metadata?.['expected-size']);
      if (result.ContentType !== expectedContentType || !result.ContentLength || result.ContentLength > maximumBytes || expectedSize !== result.ContentLength) {
        throw Object.assign(new Error('The uploaded track is missing, has an invalid type, or exceeds the upload limit.'), { statusCode: 400 });
      }
      return `s3://${bucket}/${objectKey}`;
    })();
  return { mediaReference, format: extension };
}

export async function verifyCreatorPosterUpload(userId: string, objectKey: string) {
  const prefix = `creators/${userId}/posters/`;
  if (!objectKey.startsWith(prefix) || objectKey.includes('..')) {
    throw Object.assign(new Error('The uploaded poster does not belong to this creator.'), { statusCode: 403 });
  }
  if (config.MEDIA_STORAGE_DRIVER === 'local') return verifyLocalUpload(objectKey, prefix, 10 * 1024 * 1024);
  const { client, bucket } = getStorageConfig();
  const result = await client.send(new HeadObjectCommand({ Bucket: bucket, Key: objectKey }));
  const expectedSize = Number(result.Metadata?.['expected-size']);
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(result.ContentType ?? '') || !result.ContentLength || result.ContentLength > 10 * 1024 * 1024 || expectedSize !== result.ContentLength) {
    throw Object.assign(new Error('Uploaded poster type or size is not allowed.'), { statusCode: 400 });
  }
  return `s3://${bucket}/${objectKey}`;
}

export async function verifyCreatorUpload(userId: string, objectKey: string) {
  const prefix = `creators/${userId}/`;
  if (!objectKey.startsWith(prefix) || objectKey.includes('..')) {
    throw Object.assign(new Error('The uploaded media key does not belong to this creator.'), { statusCode: 403 });
  }
  if (config.MEDIA_STORAGE_DRIVER === 'local') {
    return verifyLocalUpload(objectKey, prefix, config.MEDIA_UPLOAD_MAX_BYTES);
  }
  const { client, bucket } = getStorageConfig();
  const result = await client.send(new HeadObjectCommand({ Bucket: bucket, Key: objectKey }));
  if (result.ContentType !== 'video/mp4' || !result.ContentLength || result.ContentLength > config.MEDIA_UPLOAD_MAX_BYTES) {
    throw Object.assign(new Error('The uploaded object is missing, has an invalid type, or exceeds the upload limit.'), { statusCode: 400 });
  }
  return `s3://${bucket}/${objectKey}`;
}

export async function createAdvertiserUpload(userId: string, contentLength: number) {
  if (!Number.isSafeInteger(contentLength) || contentLength < 1 || contentLength > config.MEDIA_UPLOAD_MAX_BYTES) {
    throw Object.assign(new Error('The selected video exceeds the configured upload limit.'), { statusCode: 413 });
  }
  const key = `advertisers/${userId}/${randomUUID()}.mp4`;
  if (config.MEDIA_STORAGE_DRIVER === 'local') {
    return { uploadUrl: createLocalUploadUrl(key, 'video/mp4', contentLength), objectKey: key, contentType: 'video/mp4', expiresInSeconds: uploadLifetimeSeconds };
  }
  const { client, bucket } = getStorageConfig();
  const command = new PutObjectCommand({ Bucket: bucket, Key: key, ContentType: 'video/mp4' });
  const uploadUrl = await getS3SignedUrl(client, command, { expiresIn: 600, signableHeaders: new Set(['content-type']) });
  return { uploadUrl, objectKey: key, contentType: 'video/mp4', expiresInSeconds: 600 };
}

export async function verifyAdvertiserUpload(userId: string, objectKey: string) {
  const prefix = `advertisers/${userId}/`;
  if (!objectKey.startsWith(prefix) || objectKey.includes('..')) {
    throw Object.assign(new Error('The uploaded media key does not belong to this advertiser.'), { statusCode: 403 });
  }
  if (config.MEDIA_STORAGE_DRIVER === 'local') return verifyLocalUpload(objectKey, prefix, config.MEDIA_UPLOAD_MAX_BYTES);
  const { client, bucket } = getStorageConfig();
  const result = await client.send(new HeadObjectCommand({ Bucket: bucket, Key: objectKey }));
  if (result.ContentType !== 'video/mp4' || !result.ContentLength || result.ContentLength > config.MEDIA_UPLOAD_MAX_BYTES) {
    throw Object.assign(new Error('The uploaded object is missing, has an invalid type, or exceeds the upload limit.'), { statusCode: 400 });
  }
  return `s3://${bucket}/${objectKey}`;
}

export function signPlaybackUrl(mediaReference: string) {
  if (!mediaReference.startsWith('s3://')) {
    if (mediaReference.startsWith('https://')) return mediaReference;
    if (config.MEDIA_STORAGE_DRIVER === 'local' && mediaReference.startsWith('http://')) {
      if (config.NODE_ENV === 'development') {
        return mediaReference.replace(/http:\/\/(localhost|127\.0\.0\.1)/, 'http://10.0.2.2');
      }
      return mediaReference;
    }
    throw Object.assign(new Error('The stored media reference is invalid.'), { statusCode: 500 });
  }

  if (!config.AWS_S3_BUCKET || !config.CLOUDFRONT_DOMAIN || !config.CLOUDFRONT_KEY_PAIR_ID || !config.CLOUDFRONT_PRIVATE_KEY) {
    throw unavailable('CloudFront playback signing is not configured. Set the CloudFront signing variables.');
  }
  const expectedPrefix = `s3://${config.AWS_S3_BUCKET}/`;
  if (!mediaReference.startsWith(expectedPrefix)) {
    throw Object.assign(new Error('The media object is outside the configured bucket.'), { statusCode: 403 });
  }
  const key = mediaReference.slice(expectedPrefix.length);
  const domain = config.CLOUDFRONT_DOMAIN.replace(/^https?:\/\//, '').replace(/\/$/, '');
  const url = `https://${domain}/${key.split('/').map(encodeURIComponent).join('/')}`;
  const privateKey = config.CLOUDFRONT_PRIVATE_KEY.replace(/\\n/g, '\n');
  return getCloudFrontSignedUrl({
    url,
    keyPairId: config.CLOUDFRONT_KEY_PAIR_ID,
    privateKey,
    dateLessThan: new Date(Date.now() + 5 * 60 * 1000).toISOString(),
  });
}

export function signAdminPlaybackUrl(mediaReference: string) {
  const playbackUrl = signPlaybackUrl(mediaReference);
  if (config.MEDIA_STORAGE_DRIVER === 'local' && config.NODE_ENV === 'development') {
    return playbackUrl.replace(/^http:\/\/10\.0\.2\.2(?=:\d+\/)/, 'http://localhost');
  }
  return playbackUrl;
}

export async function deleteStoredMediaReferences(mediaReferences: string[]) {
  const uniqueReferences = Array.from(new Set(mediaReferences.filter(Boolean)));
  await Promise.all(uniqueReferences.map(async (reference) => {
    if (reference.startsWith('s3://')) {
      const expectedPrefix = `s3://${config.AWS_S3_BUCKET}/`;
      if (!reference.startsWith(expectedPrefix)) return;
      const { client, bucket } = getStorageConfig();
      await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: reference.slice(expectedPrefix.length) }));
      return;
    }

    if (!reference.startsWith('http://')) return;
    let parsedUrl: URL;
    try {
      parsedUrl = new URL(reference);
    } catch {
      return;
    }
    const allowedHosts = new Set(['localhost', '127.0.0.1', '10.0.2.2']);
    if (!allowedHosts.has(parsedUrl.hostname) || parsedUrl.port !== String(config.PORT) || !parsedUrl.pathname.startsWith('/uploads/')) return;
    const key = parsedUrl.pathname.slice('/uploads/'.length).split('/').map(decodeURIComponent).join('/');
    if (!key || key.includes('..')) return;
    const filePath = resolve(uploadDirectory, key);
    if (!filePath.startsWith(`${uploadDirectory}/`) && !filePath.startsWith(`${uploadDirectory}\\`)) return;
    await unlink(filePath).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'ENOENT') throw error;
    });
  }));
}

function adminUploadPrefix(adminId: string, purpose: AdminUploadPurpose) {
  if (purpose === 'subtitle') return `admin/${adminId}/tracks/subtitles/`;
  if (purpose === 'dubbedAudio') return `admin/${adminId}/tracks/audio/`;
  return `admin/${adminId}/${purpose}/`;
}

function adminUploadContentTypes(purpose: AdminUploadPurpose): Record<string, string> {
  if (purpose === 'poster') return { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
  if (purpose === 'media') return { 'video/mp4': 'mp4' };
  return creatorTrackContentTypes[purpose];
}

function adminUploadMaximumBytes(purpose: AdminUploadPurpose) {
  if (purpose === 'poster') return 10 * 1024 * 1024;
  if (purpose === 'media') return config.MEDIA_UPLOAD_MAX_BYTES;
  return creatorTrackMaximumBytes(purpose);
}

export async function createAdminUpload(adminId: string, purpose: AdminUploadPurpose, contentType: string, contentLength: number) {
  const extension = adminUploadContentTypes(purpose)[contentType];
  const maximumBytes = adminUploadMaximumBytes(purpose);
  if (!extension) {
    const message = purpose === 'poster'
      ? 'Poster files must be JPEG, PNG, or WebP.'
      : purpose === 'media'
        ? 'Media files must be MP4.'
        : purpose === 'subtitle'
          ? 'Subtitle files must be WebVTT (.vtt) or SubRip (.srt).'
          : 'Dubbed audio files must be M4A, MP3, AAC, or WAV.';
    throw Object.assign(new Error(message), { statusCode: 400 });
  }
  if (!Number.isSafeInteger(contentLength) || contentLength < 1 || contentLength > maximumBytes) {
    throw Object.assign(new Error(`File size must be between 1 byte and ${maximumBytes} bytes.`), { statusCode: 413 });
  }
  const objectKey = `${adminUploadPrefix(adminId, purpose)}${randomUUID()}.${extension}`;
  if (config.MEDIA_STORAGE_DRIVER === 'local') {
    return {
      uploadUrl: createLocalUploadUrl(objectKey, contentType, contentLength),
      objectKey,
      contentType,
      requiredHeaders: {},
      expiresInSeconds: uploadLifetimeSeconds,
      maximumBytes,
    };
  }
  return {
    uploadUrl: `/api/v1/admin/media/upload?objectKey=${encodeURIComponent(objectKey)}&purpose=${purpose}`,
    objectKey,
    contentType,
    requiredHeaders: {},
    expiresInSeconds: uploadLifetimeSeconds,
    maximumBytes,
  };
}

export async function storeAdminS3Upload(
  adminId: string,
  purpose: AdminUploadPurpose,
  objectKey: string,
  request: Readable,
  contentType: string,
  declaredLength: string | undefined,
) {
  const prefix = adminUploadPrefix(adminId, purpose);
  const allowedTypes = Object.keys(adminUploadContentTypes(purpose));
  const maximumBytes = adminUploadMaximumBytes(purpose);
  if (!objectKey.startsWith(prefix) || objectKey.includes('..')) {
    request.resume();
    throw Object.assign(new Error('The uploaded object does not belong to this admin upload request.'), { statusCode: 403 });
  }
  const length = Number(declaredLength);
  if (!allowedTypes.includes(contentType) || !Number.isSafeInteger(length) || length < 1 || length > maximumBytes) {
    request.resume();
    throw Object.assign(new Error('The uploaded file type or size is not allowed.'), { statusCode: 400 });
  }

  const { client, bucket } = getStorageConfig();
  let receivedBytes = 0;
  let prefixBytes = Buffer.alloc(0);
  const limiter = new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      receivedBytes += chunk.length;
      if (receivedBytes > length || receivedBytes > maximumBytes) {
        callback(Object.assign(new Error('The uploaded file exceeds the requested size.'), { statusCode: 413 }));
        return;
      }
      if (prefixBytes.length < 4096) prefixBytes = Buffer.concat([prefixBytes, chunk.subarray(0, 4096 - prefixBytes.length)]);
      callback(null, chunk);
    },
  });
  const abortController = new AbortController();
  const putPromise = client.send(new PutObjectCommand({
    Bucket: bucket,
    Key: objectKey,
    ContentType: contentType,
    ContentLength: length,
    Metadata: { 'expected-size': String(length) },
    Body: limiter,
  }), { abortSignal: abortController.signal });
  try {
    await Promise.all([
      pipeline(request, limiter, { signal: abortController.signal }),
      putPromise,
    ]);
    if (receivedBytes !== length || !hasValidFileSignature(contentType, prefixBytes)) {
      throw Object.assign(new Error('Uploaded file type or size is not valid.'), { statusCode: 400 });
    }
  } catch (error) {
    abortController.abort();
    await putPromise.catch(() => undefined);
    await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: objectKey })).catch(() => undefined);
    throw error;
  }
}

export async function verifyAdminUpload(adminId: string, purpose: 'poster' | 'media', objectKey: string) {
  const prefix = `admin/${adminId}/${purpose}/`;
  if (!objectKey.startsWith(prefix) || objectKey.includes('..')) {
    throw Object.assign(new Error('The uploaded object does not belong to this admin upload request.'), { statusCode: 403 });
  }
  const maximumBytes = purpose === 'poster' ? 10 * 1024 * 1024 : config.MEDIA_UPLOAD_MAX_BYTES;
  if (config.MEDIA_STORAGE_DRIVER === 'local') {
    return verifyLocalUpload(objectKey, prefix, maximumBytes);
  }
  const { client, bucket } = getStorageConfig();
  const result = await client.send(new HeadObjectCommand({ Bucket: bucket, Key: objectKey }));
  const allowedTypes = purpose === 'poster' ? ['image/jpeg', 'image/png', 'image/webp'] : ['video/mp4'];
  const expectedSize = Number(result.Metadata?.['expected-size']);
  if (!result.ContentType || !allowedTypes.includes(result.ContentType) || !result.ContentLength || result.ContentLength > maximumBytes || !Number.isSafeInteger(expectedSize) || expectedSize !== result.ContentLength) {
    throw Object.assign(new Error('Uploaded file type or size is not allowed.'), { statusCode: 400 });
  }
  return `s3://${bucket}/${objectKey}`;
}

export async function verifyAdminTrackUpload(adminId: string, kind: CreatorTrackKind, objectKey: string) {
  const folder = kind === 'subtitle' ? 'subtitles' : 'audio';
  const prefix = `admin/${adminId}/tracks/${folder}/`;
  if (!objectKey.startsWith(prefix) || objectKey.includes('..')) {
    throw Object.assign(new Error('The uploaded track does not belong to this admin upload request.'), { statusCode: 403 });
  }
  const extension = objectKey.split('.').pop()?.toLowerCase() ?? '';
  const expectedContentType = creatorTrackContentTypesByExtension[kind][extension];
  if (!expectedContentType) {
    throw Object.assign(new Error('The uploaded track file format is not supported.'), { statusCode: 400 });
  }
  const maximumBytes = creatorTrackMaximumBytes(kind);
  const mediaReference = config.MEDIA_STORAGE_DRIVER === 'local'
    ? await verifyLocalUpload(objectKey, prefix, maximumBytes)
    : await (async () => {
      const { client, bucket } = getStorageConfig();
      const result = await client.send(new HeadObjectCommand({ Bucket: bucket, Key: objectKey }));
      const expectedSize = Number(result.Metadata?.['expected-size']);
      if (result.ContentType !== expectedContentType || !result.ContentLength || result.ContentLength > maximumBytes || expectedSize !== result.ContentLength) {
        throw Object.assign(new Error('The uploaded track is missing, has an invalid type, or exceeds the upload limit.'), { statusCode: 400 });
      }
      return `s3://${bucket}/${objectKey}`;
    })();
  return { mediaReference, format: extension };
}
