# Cineva

Cineva contains a React Native mobile app, a Node.js API, and an admin console.

## Run the mobile app

Install dependencies and start Metro from the repository root. In another terminal, launch Android:

```sh
npm install
npm start
npm run android
```

For iOS, install CocoaPods dependencies with `bundle install` and `bundle exec pod install`, then run `npm run ios`.
## API

The mobile app uses `https://d3lbgtalyo6suh.cloudfront.net/api/v1` as its API base URL. For local API development, change `API_BASE_URL` in `src/api/client.ts` to `http://10.0.2.2:5000/api/v1` for the Android emulator or `http://localhost:5000/api/v1` for the iOS simulator. Keep Metro running. For an Android phone connected by USB, forward Metro with `adb reverse tcp:8081 tcp:8081`; when using the local API, also forward port 5000 with `adb reverse tcp:5000 tcp:5000`.

From the repository root:

```sh
cd api
npm install
# Configure DATABASE_URL and JWT_SECRET in api/.env first.
npm run db:migrate
npm run dev
```

The API uses PostgreSQL with PostGIS for geography and location rules. Install PostGIS on the PostgreSQL server, create the database with `api/sql/00_create_database.sql`, then set `DATABASE_URL` and a JWT secret of at least 32 characters in `api/.env`. Run `npm run db:migrate` before starting the API; it applies the schema and migrations through 022, including the expanded ad age ranges in migration 021, without inserting development fixtures. Existing databases must run this migration before campaigns can target the new age ranges. Migrations preserve existing business data; retired payment-provider records are retained as `LEGACY`. `npm run db:migrate:integrations` also applies the payment-provider/ad, audience-analytics, engagement/referral, demo-content cleanup, coin-wallet, media-track, and content-taxonomy migrations. New checkout uses Stripe. `npm run db:seed` is an explicit development-only operation that adds sample accounts; do not run it for production data.

Media files are stored outside PostgreSQL. The API defaults to `MEDIA_STORAGE_DRIVER=local` outside production and streams uploads into `api/uploads/`, serving them under `/uploads/`; set the server-side `PUBLIC_API_URL` to the public API origin for client-facing URLs and checkout redirects. This setting does not configure the mobile app's API base URL. Set `MEDIA_STORAGE_DRIVER=s3` to use direct S3 presigned uploads. Production defaults to S3, and should use an IAM role or other standard AWS SDK credentials plus a private bucket. PostgreSQL stores only media URL references. Local disk storage is for development and is not durable or horizontally shared.

Content submissions include separate vertical and horizontal poster images and support selecting multiple genres. Vertical artwork is used for catalog cards and detail views; horizontal artwork is used for the mobile Home featured banner, which falls back to the vertical image for older content. The Home feed also groups content into Trending Now (most distinct playback sessions in the last 30 days), Original Series (series content), and New Releases (most recently created content).

## Industry Hub

The mobile Discover screen links to an opt-in Industry Hub for creator and industry profiles, connection requests, moderated project/script/IP pitches, and funding-interest inquiries. An inquiry is not an investment transaction and does not transfer or hold funds.

`npm run db:migrate` applies migration 018 for the Industry Hub, migration 020 for episode media-language metadata and the coin wallet, migration 021 for uploaded media tracks and expanded ad age ranges, and migration 022 for content taxonomy and age ratings. AI story ideas are optional and require `AWS_REGION` (or `AWS_DEFAULT_REGION`), `BEDROCK_STORY_MODEL_ID`, and AWS SDK credentials with permission to invoke the selected Bedrock model. The AI action reports a clear configuration error when unavailable. Upload forms support subtitle and dubbed-audio files for playback.

Viewers can top up coins through Stripe Checkout and spend 10 coins to permanently unlock eligible non-VIP episodes. VIP-exclusive episodes still require VIP. The initial packs are 100 coins for RM 4.90, 250 coins for RM 9.90, and 600 coins for RM 19.90; signed, amount-verified Stripe webhooks credit balances. Configure Stripe as described below before enabling coin top-ups.

## External Services

Copy the non-secret variable names from `api/.env.integrations.example` into `api/.env` and replace every placeholder locally. AWS uses the standard SDK credential chain or an attached IAM role; scope its permissions to the private media bucket. Configure a private S3 bucket, a CloudFront distribution restricted to that bucket, and a trusted key group whose private key is held only by the API. Uploads accept MP4, but the API does not transcode it into HLS/DASH or produce segments; production streaming should connect an asynchronous transcoding pipeline and store the resulting manifest URL in the episode record. CloudFront playback URLs expire after five minutes.

VIP and coin checkout use Stripe Checkout in test mode by default and offer cards and FPX. Set `STRIPE_SECRET_KEY` to a Stripe test secret key and `STRIPE_WEBHOOK_SECRET` to the webhook signing secret. For local development, run `stripe listen --forward-to localhost:5000/api/v1/payments/stripe/webhook` and use the printed webhook secret; hosted Stripe webhooks require a public HTTPS endpoint. Set `PUBLIC_API_URL` to an API URL reachable by the client for Checkout success and cancel redirects. The authenticated checkout endpoints create hosted sessions; only signed, amount-verified Stripe webhooks grant VIP access or coin balance. E-wallets are not enabled yet, but use the same hosted Checkout integration when added. Production requires a registered and approved Stripe merchant account, live keys, and `STRIPE_MODE=live`. Automatic recurring billing is not configured.

Advertisers can submit HTTPS creatives and budgets. New campaigns target free members because VIP membership is ad-free; VIP members never receive ads, including campaigns targeted at all ad-supported viewers. New campaigns remain pending review and cannot reach viewers until an administrator approves and activates them. Support tickets are stored for the customer and can be managed from the admin console. Provider-dependent routes return an explicit configuration error until their account settings are complete; no fake payment, media, ad, or ticket success is generated.

## Audience Analytics

The admin console's Audience analytics view reports daily/monthly active authenticated viewers, 30-day unique viewers and watch time, playback-session duration, programme completion and last observed drop-off position, new-account-to-premium conversion, recorded subscription cancellations/term expiries and failed-checkout counts, subscription/ad revenue estimates, ARPU, revenue per active viewer, device, country, and ad impression/completion/click-through metrics. The admin-only `GET /api/v1/admin/analytics` endpoint serves the data; DAU/MAU and daily trends are based on playback heartbeats, not app opens. Session duration is accumulated watch time, not elapsed time while paused. Conversion is accounts created and converted to premium within the same rolling 30-day cohort. ARPU is successful MYR subscription revenue per paying account over 30 days; ad revenue is estimated from delivered impression CPM and is not a finance ledger. As subscription plans currently use one-time checkout rather than automatic recurring billing, term expiry and failed/abandoned checkouts are reported separately, not treated as recurring-card cancellations. Current cancellation records are generated by administrative membership revocation; self-service cancellation and recurring-payment stop events are not available until those flows are implemented.

Playback and ad tracking stores authenticated account IDs, device family, playback/ad positions, durations, and event times. Country is coarse and optional: only set `TRUST_PROXY=true` when the API is behind a trusted reverse proxy that supplies `CF-IPCountry` or `X-Vercel-IP-Country`. Viewers can optionally enable location sharing in Profile. When enabled, location is collected only during active playback, rounded to about 1 km before storage, and used to estimate the state/area name for admin Audience analytics. Exact coordinates are not stored. Area lookups use OpenStreetMap Nominatim, are cached by rounded location, and are limited to one request per second per API process. Set `VIEWER_GEOCODER_URL` to use a compatible reverse-geocoding service instead. Users can turn sharing off in Profile at any time.

## Engagement and Referrals

Migration 010 adds an in-app notification inbox, channel preferences, audience-targeted notification campaigns, campaign/referral/influencer/promotion code records, signup attribution, and a reward ledger. Authenticated users can read/mark notifications, manage channel preferences, get a personal short referral code (for example `GS-ABC123`), and see referral attribution and reward status. Registration accepts an optional `referralCode`; attribution is recorded at signup, with self-referrals, expired/inactive codes, and exhausted redemption limits rejected. Previously issued longer referral codes remain valid. Admins can create and send `IN_APP` campaigns to all, free, or VIP accounts; `{{name}}` is replaced with each recipient's name. Other channels can be saved as campaign drafts, but sending returns an explicit not-configured error until a delivery provider is integrated. `scheduledAt` is stored for future scheduling, but no scheduler currently dispatches campaigns automatically.

Referral and promotion rewards are configuration and ledger records only: codes do not yet discount Stripe checkouts or grant subscription time/credit automatically. Qualification rules, reward amounts, approval, and fulfillment must be implemented before offering incentives. Push-token registration/delivery, email delivery, SMS, WhatsApp, campaign analytics, and notification UI are future integrations; channel preferences default to opt-in only for in-app messages. No third-party messaging provider is required or contacted by this foundation.

The mobile viewer flow supports account registration and sign-in through the API. Sign-up includes optional, off-by-default ad-personalization consent; only when enabled must the user choose an age range and gender. Those choices are saved with the new account; ad-personalization controls are not shown in Profile. Every new account starts as a Basic user (Viewer); Creator and Advertiser roles can be added from the profile after reviewing and confirming the change. The current API does not include a first-administrator provisioning command; create an administrator through a separately secured operational process before using the admin console on a fresh database.

## Admin Web

The operational admin console lives in `admin-web` and uses the same API. With the API running:

```sh
cd admin-web
npm install
npm run dev
```

Open `http://localhost:5173` and sign in with an administrator account provisioned in the database. The console supports content approval/rejection, payout decisions, campaign approval/rejection and pause/resume, user review, platform metrics, watch telemetry, and audited admin actions.
