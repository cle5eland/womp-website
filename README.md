This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

## Environment variables

Copy `.env.example` to `.env.local` and fill in any values you want to use locally:

```bash
cp .env.example .env.local
```

`.env*` is already gitignored, so real secrets stay out of the repo.

### Spotify stats

Followers and top tracks come from the official Web API (`SPOTIFY_CLIENT_ID` / `SPOTIFY_CLIENT_SECRET`). Monthly listeners and all-time streams aren't in that API, so an admin copies them from Spotify for Artists at `/admin/spotify`, and the press kit shows them with their date. With nothing entered, those two tiles are hidden.

**Don't read them from Spotify's internal endpoints or web pages.** Spotify's Developer Terms prohibit scraping, and it would put the app's API access at risk.

### Spotify pre-saves

A fan signs in to Spotify at `/presave/<slug>` before a release, and an hourly job saves the release to their library once it's out. Pre-saves are managed at `/admin/presaves`. Setup, rules and limits are in [`docs/spotify-presave.md`](docs/spotify-presave.md). Until Spotify approves the app for its Business tier, only the app's owner and five people added in the Spotify dashboard can use it.

### SoundCloud API

The SoundCloud stats panel pulls live data from the official SoundCloud API. To enable it, register an app at [developers.soundcloud.com](https://developers.soundcloud.com/docs/api/register-app) and set:

| Variable | Required | Description |
| --- | --- | --- |
| `SOUNDCLOUD_CLIENT_ID` | Yes (for API path) | The client ID from your registered SoundCloud app. |
| `SOUNDCLOUD_CLIENT_SECRET` | Yes (for API path) | The matching client secret. Server-only; never exposed to the browser. |

The credentials are used server-side only (the module that reads them is marked `"server-only"`). Tokens are obtained via OAuth 2.1 client_credentials, cached in memory, and refreshed proactively to stay within SoundCloud's per-app rate limits (50 token requests per 12h).

If credentials are not configured, the site degrades gracefully by reading the same fields from the public profile page's hydration JSON, so local dev still works without secrets.

**Production:** set these in your host's secret manager (Vercel Project Settings → Environment Variables, or the Cursor Cloud Agents secrets dashboard). Don't paste real values into chat or commits — rotate immediately if you do.

## Download gates

A download gate is a public page for one song (`/gate/<slug>`) where a fan gives a name and email, connects SoundCloud for like / repost / comment / follow, optionally follows on Spotify, follows on Instagram by default (open the profile, then attest), and gets a download in return. Gates are managed at `/admin/gates`.

Design notes and the reasoning behind the constraints live in [`docs/download-gate-plan.md`](docs/download-gate-plan.md). Spotify follow is in [`docs/spotify-gate-plan.md`](docs/spotify-gate-plan.md); Instagram follow is in [`docs/instagram-gate-plan.md`](docs/instagram-gate-plan.md). The short version of what matters when changing this code:

- **Writes need a user token.** `lib/soundcloud-auth.ts` holds an app-level client-credentials token that can only *read*. Like / repost / comment / follow all require the Authorization Code + PKCE flow in `lib/soundcloud-user-auth.ts`.
- **Email is identity.** Name + email is step 1. Unlock rows key on `(gate_id, lower(email))`. Returning fans re-enter the same address (or keep the claim cookie) instead of reconnecting SoundCloud to download.
- **One SoundCloud action per click, no bulk button.** SoundCloud's API terms only permit acting on a user's behalf for actions "specifically and deliberately initiated by the user". Comment text is always written by the fan and never pre-filled.
- **Spotify and Instagram follows are honor-system.** The gate opens the profile; the fan follows there and attests. We do not request a Spotify or Instagram user grant.
- **The gated file is never SoundCloud audio.** The terms prohibit apps that persist or re-serve SoundCloud content, so the deliverable is always a file you upload or a URL you host. There is deliberately no code path from a track to a download.
- **Gates never store fan OAuth tokens.** (Spotify pre-saves do, until release day; see below.) SoundCloud tokens live in an encrypted cookie for their ~1 hour lifetime. Download entitlement comes from our own unlock record, so it survives token expiry.
- **The comment endpoint is not idempotent.** `gate_unlocks.commented_at` is the guard that stops a refresh from posting duplicate comments — check it before calling the API.

### Setup

1. **Database.** Any Postgres works; **Neon via the Vercel Marketplace** is the recommended option (Vercel → Storage → Create → Neon). Its integration injects `DATABASE_URL` (pooled) and `DATABASE_URL_UNPOOLED` (direct) automatically, which is exactly what this code reads — so production needs no manual variable. Locally, `vercel env pull .env.local`, or paste the **pooled** string (its host contains `-pooler`) into `DATABASE_URL` by hand. Then apply the schema:

```bash
npm run db:migrate
npm run db:check   # verifies connection, schema, role permissions, and env vars
```

The app must use the pooled endpoint: serverless functions open a connection per instance and will exhaust a direct connection limit under load. `npm run db:check` warns if it spots a direct string. Migrations are the opposite case — DDL and multi-statement transactions are what a transaction-mode pooler handles worst — so `db:migrate` prefers `DATABASE_URL_UNPOOLED` when it exists and falls back to `DATABASE_URL`.

You can paste a provider's connection string verbatim. Neon appends `channel_binding=require` and Supabase's pooled string appends `pgbouncer=true`; both are client-side libpq parameters that `postgres.js` would otherwise forward to the server, which rejects them with a confusing `unrecognized configuration parameter`. `sanitizeConnectionString` in `lib/db.ts` strips them.

Neon's free tier suspends compute after ~5 minutes idle and wakes in a few hundred milliseconds, so the first gate view after a quiet spell is slightly slow. It never pauses permanently. (Supabase's free tier *does* pause after 7 days of inactivity and needs a manual unpause, which is why it is not the default recommendation for a site with bursty traffic.)

2. **Session secret.** `GATE_SESSION_SECRET=$(openssl rand -base64 32)`. Required in production; local dev falls back to a development default.

3. **SoundCloud app.** Registering one requires an **Artist Pro** subscription. Create it at [soundcloud.com/you/apps](https://soundcloud.com/you/apps), reuse the same `SOUNDCLOUD_CLIENT_ID` / `SOUNDCLOUD_CLIENT_SECRET` as the stats panel, and set the app's redirect URI to exactly:

```
https://djwomp.com/api/soundcloud/callback
```

Then set `SOUNDCLOUD_OAUTH_REDIRECT_URI` to the same value. **SoundCloud allows one redirect URI per app**, which is why there is a single site-wide callback and the gate slug travels in the signed OAuth `state`. It also means you cannot point the same app at localhost and production — see mock mode below, or ask SoundCloud support for a second credential set.

4. **File storage (optional).** Connect a Vercel Blob store to get `BLOB_READ_WRITE_TOKEN` and upload files through the admin UI. Files go from the browser straight to Blob, because serverless request bodies cap out well below the size of a master. Without a Blob store you can still paste a download URL you host.

5. **First admin.** Set `ADMIN_BOOTSTRAP_EMAIL` and `ADMIN_BOOTSTRAP_PASSWORD` (12+ characters), visit `/admin/login`, press **Create admin account**, sign in, then remove both variables. The bootstrap route refuses to run once an account exists.

6. **Privacy policy.** `/privacy` is required — the API terms oblige any app processing user data to publish one. Set `PRIVACY_CONTACT_EMAIL` so deletion requests have somewhere to go.

Accounts live in `gate_admins` and every gate carries an `owner_id`, so adding a second person later is an insert rather than a migration.

### Local development without SoundCloud credentials

Because production owns the only redirect URI, set:

```bash
GATE_MOCK_SOUNDCLOUD=true
```

"Connect with SoundCloud" then mints a fake fan session and the four write calls become no-ops, so the entire gate flow is clickable end to end. Track resolution returns a synthetic track, so you can create gates too. The flag is ignored when `NODE_ENV=production`.

### Operations

- `/api/cron/gate-retention` runs daily (see `vercel.json`) and deletes abandoned unlock rows older than 30 days. Completed unlocks are kept, since they are the record of who earned a download. It uses the same `CRON_SECRET` as the Instagram crons.
- Each gate's admin page has a **CSV export** of completed unlocks — name, email, consent flag, per-action timestamps, download count.

## Public assets (images)

Press photos, hero, and profile images live under `public/assets/`. **Run this before committing new or replaced images:**

```bash
npm run optimize-assets
```

The script resizes/compresses large JPEG/PNG/WebP files (gallery long edge ≤ 2000px, hero ≤ 2560px, profile ≤ 1600px). Unoptimized multi‑megabyte originals make Next.js `Image` optimization spike server memory on Vercel.

**Checklist when adding gallery photos:**

1. Drop files in `public/assets/gallery/`
2. `npm run optimize-assets`
3. Remove duplicate stems if you have both `.jpg` and `.jpeg` for the same shot
4. If you renamed `profile_pic` (e.g. `.png` → `.jpg`), update `profileHighlightImage` in `lib/epk-data.ts`

Agents: use the project skill `.cursor/skills/optimize-public-assets` for the full workflow.

### Instagram Graph API

The Instagram stats panel pulls follower / following / post counts for @wompbass from the official Instagram Graph API (`GET graph.instagram.com/<version>/me`, token in the `Authorization` header).

**Token.** It uses the Instagram keyword bot's token (see [Instagram keyword bot → Token](#token) below), which already has `instagram_business_basic`. There's no separate Instagram app, token or refresh job for the stats: the bot's daily cron keeps that one token alive. Without `DATABASE_URL` and the `IG_BOT_*` settings (local dev, usually), the panel renders `—` instead of breaking.

**Daily health check** → `/api/cron/instagram-health`

1. Exercises the live API (a token can die without warning; a password change or revoked grant kills it immediately).
2. Stores the result as a last-known-good snapshot in Global Config (formerly Edge Config).
3. Alerts Discord and returns a 5xx on failure, so it shows up in Vercel's cron failure metrics too.
4. Pings `HEALTHCHECK_PING_URL` only on a fully clean run. Crons only run against the production deployment, so a rollback or a dropped `vercel.json` would silently disable all monitoring; the external dead-man's-switch catches that.

It rotates nothing, so it's also the safe way to ask "do the stats work right now?" by hand: `vercel crons run /api/cron/instagram-health`.

**Graceful degradation.** When the live call fails, the panel serves the stored snapshot labeled "As of <date>" instead of an empty state, so a token problem is invisible to visitors. Only once the snapshot passes 30 days old does it revert to `—` and "Data unavailable".

One-time setup for the snapshot:

1. Create a Global Config store in the Vercel dashboard and connect it to this project (Storage tab -> Connect Store). This auto-adds a connection string env var (`GLOBAL_CONFIG` or `EDGE_CONFIG` depending on when you connect it — the SDK checks both).
2. Create a **project-scoped** Vercel API token so a leak can't reach anything else, and set it as `VERCEL_API_TOKEN`:

   ```bash
   vercel tokens add "womp instagram cron" --project prj_...
   ```

3. Set the remaining production env vars: `EDGE_CONFIG_ID`, `CRON_SECRET` (required — the cron routes refuse to run without it rather than being publicly callable), `DISCORD_ALERT_WEBHOOK_URL`, and optionally `HEALTHCHECK_PING_URL`. See `.env.example` for descriptions.

**Secrets:** never commit app secrets or access tokens. If a secret is pasted into chat or committed, rotate it in the Meta dashboard immediately.

## Instagram keyword bot

Sends a preset DM when someone DMs or comments a keyword on @wompbass, like ManyChat's keyword flows. Design and status: [`docs/instagram-keyword-bot-plan.md`](docs/instagram-keyword-bot-plan.md). **Status:** keyword replies ("now" mode) are built. Until Meta grants Advanced Access through App Review, only accounts with a role on the app (admins and Instagram Testers) trigger it. "Release" mode (confirm now, send on release day) comes later.

It's kept apart from the rest of the site:

- Code lives only in `lib/ig-bot/*` and `app/api/ig-bot/*`. The one exception: the Instagram stats panel (`lib/instagram-stats.ts`) reads the bot's token, read-only.
- It uses the **womp** Meta app (Meta app ID `613955237848177`, Instagram app ID `990108593430393`). Its env vars are all `IG_BOT_*` (see `.env.example`).
- Its database tables are all `ig_bot_*` and its migrations only add tables. Migrations run during `npm run build`, so a broken one would block every deploy.

### Token

The bot has its own long-lived token for @wompbass with `instagram_business_basic`, `_manage_messages` and `_manage_comments`. **The website owns this token and is the only thing that refreshes it.** The Instagram stats panel reads it too. `~/code/reel_insights` has a separate token from its own login and refreshes that one itself; neither touches the other's.

- Stored encrypted in the one-row `ig_bot_token` table, with a key derived from `GATE_SESSION_SECRET` (or `IG_BOT_TOKEN_KEY` if set). Rotating that secret means re-running step 3 below. It's never shown in a browser or logged.
- `/api/ig-bot/cron/daily` (`vercel.json`) refreshes it once it's a day old, verifies it still belongs to `IG_BOT_ACCOUNT_ID`, and alerts Discord (`[ig-bot]`) on any failure or if expiry gets within 14 days. Until `IG_BOT_ENABLED=true`, a missing token doesn't alert.

### One-time setup

1. Meta dashboard → womp → Use cases → Instagram API → **API setup with Instagram login → Set up Instagram business login → Business login settings**: add `https://www.djwomp.com/api/ig-bot/oauth/callback` to the OAuth redirect URIs.
2. Vercel env (Production): `IG_BOT_APP_ID` and `IG_BOT_ACCOUNT_ID` (values in `.env.example`), and `IG_BOT_APP_SECRET` (paste it from the same Meta screen, marked Sensitive). Redeploy.
3. Sign in at `/admin/login`, then open `/api/ig-bot/oauth/start` and approve as @wompbass. The page confirms the account and how long the token lasts.
4. Check it: `vercel crons run /api/ig-bot/cron/daily` should return `"action":"fresh"`.

If refresh ever fails for good (password change, revoked access), repeat step 3.

### Webhook

`/api/ig-bot/webhook` receives Meta's `messages` and `comments` events.

- **GET** is Meta's subscription handshake, checked against `IG_BOT_VERIFY_TOKEN`.
- **POST** rejects anything whose `X-Hub-Signature-256` doesn't match an HMAC of the raw body with `IG_BOT_APP_SECRET` (Instagram Login) or `IG_BOT_META_APP_SECRET` (Unified login) (403). Events from the setup `IG_BOT_LOGIN` doesn't select are logged (IDs and payload structure, never text) and not acted on.
- With `IG_BOT_ENABLED` off, it acknowledges events and does nothing.
- Otherwise it answers 200 right away and handles the events after the response. Each event gets one log line (`[ig-bot] dm mid=… from=… chars=… keyword=… action=…`). Message text is never logged.

### Keywords

Keywords and every word the bot sends live in [`lib/ig-bot/config.ts`](lib/ig-bot/config.ts). The bot never writes text of its own; to change a reply, edit that file and deploy. `node --test lib/ig-bot/*.test.ts` checks the file (and pins the approved text).

- A keyword matches anywhere in a DM or comment, ignoring case (`DONTSTOP`, `dontstop`, `#DontStop!`).
- **DM** with the keyword → the bot DMs back `dmText`.
- **Comment** with the keyword, on any post → the bot sends `dmText` as a private reply (Meta allows one per comment, within 7 days), then, only if that went through, posts one of `publicReplies` at random under the comment.
- Each DM or comment is acted on **at most once**: a row in `ig_bot_sends` is written before sending and nothing is retried. A send that times out is recorded as `unknown`.
- **Throttle:** someone who already got a keyword on a channel in the last 24 hours (`IG_BOT_THROTTLE_HOURS`) gets nothing for repeating it there. A DM and a comment are throttled separately, so a fan who can't find the private reply can still DM the keyword.
- `IG_BOT_DRY_RUN=true` logs what would be sent without sending. `IG_BOT_ENABLED` off stops everything.
- Failures alert Discord (`[ig-bot] …`). `ig_bot_sends` keeps sender IDs and outcomes, never text, and the daily cron deletes rows older than 8 days.

Setup, in the Meta dashboard → womp → Use cases → Instagram API → API setup with Instagram login → **3. Configure webhooks**:

1. Callback URL `https://www.djwomp.com/api/ig-bot/webhook`, verify token = `IG_BOT_VERIFY_TOKEN`, then **Verify and save**.
2. Subscribe the `messages` and `comments` fields.
3. Check @wompbass's **Webhook Subscription** toggle under "2. Generate access tokens" is On.

### Switching to Unified login

Meta calls Instagram Login "legacy" and recommends Unified login (Facebook Login for Business on `graph.facebook.com`, permissions `instagram_basic`, `instagram_manage_messages`, `instagram_manage_comments`). Approval for one setup's permissions doesn't carry over to the other's, so the bot moves before App Review. Both setups run side by side during the switch, and `IG_BOT_LOGIN` picks the one that replies:

1. Meta dashboard → womp → Use cases → Instagram API → **API setup with Unified login**: create the Facebook Login for Business configuration (system-user token, **never expires**, `instagram_basic`, `instagram_manage_messages`, `instagram_manage_comments`), with redirect URI `https://www.djwomp.com/api/ig-bot/oauth/unified/callback`. Configure webhooks there with the same callback URL and verify token, fields `messages` and `comments`.
2. Vercel env (Production): `IG_BOT_META_APP_ID`, `IG_BOT_LOGIN_CONFIG_ID`, and `IG_BOT_META_APP_SECRET` (pasted by Quin, Sensitive). Leave `IG_BOT_LOGIN` unset. Redeploy.
3. Sign in at `/admin/login`, open `/api/ig-bot/oauth/unified/start`, pick the Womp portfolio and @wompbass. The callback checks the account, subscribes it to `messages` and `comments`, and stores the token in `ig_bot_unified_token`.
4. **Standby check:** DM and comment the keyword from a tester account. The logs show `[ig-bot] unified webhook (standby, not acted on) shape=…` next to the normal Instagram Login line. Confirm the shape matches what `lib/ig-bot/webhook.ts` parses.
5. Set `IG_BOT_LOGIN=unified` and redeploy. Test again from a tester account; replies now go out through `graph.facebook.com`, and Instagram Login events become the logged standby. The stats panel switches too.
6. Roll back by unsetting `IG_BOT_LOGIN`. Both tokens stay stored, and the daily cron keeps the Instagram Login token refreshed and checks that the Unified one still reads @wompbass.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
