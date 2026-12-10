ALTER TABLE episodes
  ADD COLUMN IF NOT EXISTS subtitle_tracks JSONB NOT NULL DEFAULT '[]'::JSONB,
  ADD COLUMN IF NOT EXISTS dubbed_audio_tracks JSONB NOT NULL DEFAULT '[]'::JSONB;

ALTER TABLE users DROP CONSTRAINT IF EXISTS users_ad_age_range_check;
ALTER TABLE users ADD CONSTRAINT users_ad_age_range_check
  CHECK (ad_age_range IS NULL OR ad_age_range IN ('18-24', '25-34', '35-44', '45-54', '55-64', '65+', '45+'));

ALTER TABLE ad_campaigns DROP CONSTRAINT IF EXISTS ad_campaigns_target_age_ranges_check;
ALTER TABLE ad_campaigns ADD CONSTRAINT ad_campaigns_target_age_ranges_check
  CHECK (target_age_ranges <@ ARRAY['18-24', '25-34', '35-44', '45-54', '55-64', '65+', '45+']::TEXT[]);
