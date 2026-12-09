# Plan: Instagram keyword bot

Companion to [`instagram-keyword-bot-brief.md`](instagram-keyword-bot-brief.md). The brief is mostly right. This file covers what changes after reading the repo, how the "confirm now, send on release" flow can work within Meta's rules, and the build order.

## 0. Phase 0 findings (2026-12-08, read-only)

**Meta app**
- **Music Ad Creator** (Meta app ID `613955237848177`) is **Published**. Business portfolio: Liminal Bass Events.
- Instagram app "Music Ad Creator-IG" has ID **`990108593430393`**, which matches `reel_insights`.
- The portal now calls "API setup with Instagram login" **legacy** and recommends "Unified login". See "Instagram login vs Unified login" below.

**Instagram login vs Unified login** (Meta's migration guide, read 2026-12-08)
- **No end date.** The guide says existing integrations keep working with "no end date yet". Instagram login just gets no new features, and new apps can't set it up. Music Ad Creator already has it.
- **What Unified login changes:**
  - It runs on Facebook Login for Business with the Meta app ID and secret, not the Instagram ones.
  - The host is `graph.facebook.com`, and sends go to `/{ig-user-id}/messages`.
  - The token is a "Business Integration System User" token. Whether it expires depends on configuration, so it doesn't automatically remove the need for a refresh job.
  - Permissions become `instagram_manage_messages` / `instagram_manage_comments`. On this app those still say "Add to App Review", with no access yet.
  - Webhooks are set on the app's Instagram object, and payloads follow the Facebook Login format.
  - Message IDs use a different format.
  - Both setups can run side by side, and webhooks arrive twice while they do.
- **Confirmed later the same day (see "Switching to Unified login" below):** private replies and comment webhooks both work on Unified login. The exact messages payload isn't documented.
- **Cost of switching later:** Advanced Access is granted per permission, so approval for `instagram_business_*` wouldn't carry over to `instagram_*`. Migrating after App Review means a second review.
- **Decision:** build Phases 2–3 on Instagram login. It already works with tester accounts and Standard Access, and Phase 1 is built on it. **Before submitting App Review**, re-check whether Unified login supports private replies and comment webhooks. If it does, migrate first so there's only one review. The Graph client (`lib/ig-bot/graph.ts`) and token store are small on purpose so that swap stays cheap.
- **Business portfolio:** Unified login requires the app to be owned by a business portfolio. Music Ad Creator is owned by **Liminal Bass Events**. If that portfolio is being shut down, move the app to a womp-owned portfolio first; don't delete the portfolio with the app in it. This matters for either setup.

**Switching to Unified login** (Meta docs read 2026-12-08)

What carries over:
- The sends are the same shape: `POST /{ig-user-id}/messages` for DMs and private replies (`recipient.comment_id`), and `POST /{comment-id}/replies` for public replies. Only the host changes, to `graph.facebook.com`.
- The @wompbass account ID is the same in both setups. No Facebook Page is needed.
- The callback URL can stay the same, and both setups can run side by side during the switch (expect duplicate webhooks while they do).

What changes in code (about a day, plus testing with tester accounts):
- **Login and token.** A Facebook Login for Business configuration (`config_id`), and a code exchange at `graph.facebook.com/oauth/access_token` with the **Meta** app ID and secret, not the Instagram ones. Then `/me/assigned_instagram_accounts`. The token is a Business Integration System User token, and you choose whether it expires when creating the configuration. "Never" would make the daily refresh unnecessary. Rewrites `oauth/start`, `oauth/callback`, `settings.ts` and `token-maintenance.ts`.
- **Webhooks.** Signed with the Meta app secret. Subscribed on the app plus `POST /{ig-id}/subscribed_apps` with the new token, since Instagram Login subscriptions don't carry over. Comment payloads use `value.comment_id` where Instagram Login uses `value.id`. Messages "follow the Facebook Login for Business format", with no full example, so capture real payloads in logging-only mode before switching sends over.
- **IDs.** Message IDs use a different format. Docs don't say whether a fan's Instagram-scoped ID is the same in both setups. Harmless here: `ig_bot_sends` only lives 8 days.
- **Permissions.** `instagram_manage_messages` / `_manage_comments` (plus `instagram_basic`) replace the `instagram_business_*` ones and need their own App Review.

What it depends on:
- **Business portfolio.** Required. The token belongs to the portfolio and stops working if @wompbass moves to another portfolio. So settle which portfolio owns the app and @wompbass **before** switching.
- **Business verification.** Unified login lists it as "required for production access". The app dashboard's Verification page says the same for Advanced Access in general. **Liminal Bass Events is Unverified**, so verification is on the critical path for public fans either way.
- Unsupported at launch: Handover Protocol, login through the Instagram app, the API integration helper. The bot uses none of these.

**Recommended order:** pick the owning portfolio → business verification → switch to Unified login (logging only first, then sends) → one App Review.

**Update, 2026-12-09:** the portfolio is "Womp" and it's **Verified**. The switch is built behind `IG_BOT_LOGIN` (README → "Switching to Unified login"): Unified login has its own OAuth routes, token table and webhook secret, and the setup that isn't selected is logged, never acted on. Docs re-read the same day leave two things to confirm with a tester account before flipping: the Unified `messages` payload shape (only the Instagram Login example is published), and that `POST /{ig-user-id}/messages` (DMs and `recipient.comment_id` private replies) works with a system-user token and no Page. The private-replies page documents only the Page-token form. The comments payload is documented and uses `value.comment_id`, which the parser now reads. If verification turns out to be quick and the switch isn't wanted yet, App Review on Instagram login still works; a later switch then means a second review.

**Permissions**
- `instagram_business_basic`, `_manage_comments`, `_manage_insights` and `_manage_messages` are all added. All show **"Ready for testing"**, which means **Standard Access only**. None have Advanced Access.
- Human Agent isn't added, and we don't need it.

**Webhooks and roles**
- Webhooks: **no callback URL saved yet**.
- @wompbass (IG ID `17841453318104821`) is connected, and its webhook subscription is already **On**.
- Roles: Quin (admin) and @wompbass (Instagram Tester). No other testers. Until Advanced Access, only role accounts trigger the bot, so a friend's test account must be added as an Instagram Tester.

**App Review**
- One draft, **not submitted**, with `_manage_comments`, `_manage_insights` and `_basic`. **`_manage_messages` isn't in it.**
- Basic settings say **"Currently ineligible for submission"** because the **App icon (1024×1024)** and **Category** are missing.
- Privacy policy URL is `https://www.liminalbass.com/privacy-policy`, not djwomp.com. **User data deletion** and **App domains** are empty.
- Review needs a screencast of the feature working, so submit after Phase 3 works with tester accounts. The metadata fixes can happen now.

**Vercel** (env names only, values not read)
- `DATABASE_URL`, `CRON_SECRET` and `DISCORD_ALERT_WEBHOOK_URL` are set in production.
- The site's own Instagram token-setup routes (`/api/instagram/oauth`, `/callback`) return 404 in production, so they're switched off.
- `djwomp.com` redirects to `www.djwomp.com`. Every URL registered with Meta for the bot (OAuth redirect, webhook callback) uses `https://www.djwomp.com/...` so nothing depends on that redirect. Webhook POSTs in particular shouldn't rely on Meta following one.

**Not checked:** the "Allow access to messages" toggle in the Instagram app (Quin checks this on his phone).

**Follow-up, same day**
- Quin turned on "Allow access to messages".
- Privacy policy URL changed to `https://djwomp.com/privacy` (Liminal Bass is being shut down). That page still has to describe the bot and the Meta app's other uses before App Review.
- Instagram Testers invited: `the.bronze.sun` and `plead___the___fifth`. Both are pending until each account accepts (Instagram → Settings → Website permissions / Apps and websites → Tester invites).
- App icon: 1024×1024 made from `public/assets/mascot_white.png` (white octopus on black). Quin uploaded it and set Category to Utility & productivity.
- Quin renamed the app **womp** (Meta app ID unchanged). The Instagram app name was synced to **womp - IG**; Meta adds the " - IG" suffix.
- `/privacy` now describes the bot (what's stored, the 8-day deletion, how to ask for removal). For Meta's "User data deletion" field: `https://www.djwomp.com/privacy#removing-your-data`.

## 1. Changes to the brief

### 1.1 "Send it later" is limited by Meta's 24-hour window (the big one)

An automated DM is only allowed **within 24 hours of the fan's most recent message to @wompbass**. After that, sends fail with error code 10. The only exception is the `HUMAN_AGENT` tag, which allows replies for 7 days but only for messages a person writes. Meta forbids using it for bots. Instagram has no equivalent of Messenger's recurring-notification or marketing-message opt-ins.

Two things follow from that:

- **A fan who signs up more than 24 hours before release can't be DMed automatically on release day.** That applies no matter how they signed up.
- **A comment alone doesn't open the window.** The private reply to a comment is a one-time exception: one message per comment, sent within 7 days. Nothing else can be sent until the fan replies in DMs.

So the "later" mode can't promise "we'll DM you when it drops." What it can do honestly is described in §2.

### 1.2 Use the Postgres database the site already has, not KV or Edge Config

The site already runs Neon Postgres (`DATABASE_URL`, `lib/db.ts`, `db/migrations/`) for download gates. Postgres fits dedupe, throttling and a list of release subscribers well. Edge Config doesn't: writes go through a REST API with monthly limits and take time to propagate. Adding Upstash would mean one more service for no gain.

### 1.3 The bot needs its own token from Music Ad Creator

- The site's existing Instagram token (Edge Config key `instagram_access_token`, refreshed weekly by `/api/cron/instagram-refresh`) comes from a **different** Instagram app, with only `instagram_business_basic`. I checked: the site's `INSTAGRAM_APP_ID` is not `990108593430393`. Leave that token, its keys and its cron exactly as they are.
- **Update, 2026-12-08:** the site's stats panel now reads the bot's token instead (it only needs `instagram_business_basic`, which the bot's token has). The old token, its weekly refresh cron and its setup routes are gone. Music Ad Creator was renamed "womp", and the app behind the old token ("womp website") can be deleted.
- Webhooks and the Send API work per app, so the bot needs a token minted for **Music Ad Creator** (`990108593430393`) with `instagram_business_manage_messages` and `instagram_business_manage_comments`.
- **Owner decision: two tokens, two refreshers.** The bot gets its own token from its own OAuth grant, stored and refreshed by the website. `reel_insights` keeps its own token and its weekly refresh. Neither touches the other's. Record this in both READMEs. *Verify:* after minting the bot token, run `reel_insights ... sync check` and confirm the old token still works. Re-authorizing shouldn't revoke earlier tokens, but test it.
- Store the bot token in a Postgres row, encrypted with `seal()` from `lib/crypto-utils.ts`. That keeps the bot out of the stats panel's Edge Config, and Postgres has no write quota.

### 1.4 Keeping it from interfering with the site

- All code lives under `app/api/ig-bot/*` and `lib/ig-bot/*`. Site pages import nothing from it.
- Env vars are all prefixed `IG_BOT_*`. Existing `INSTAGRAM_*` vars are never read or written.
- **Migrations run as part of `npm run build`** (`scripts/db-migrate.mjs && next build`), so a broken migration would block **every site deploy**. Bot migrations are additive only (new `ig_bot_*` tables, no changes to existing ones) and get tested with `npm run db:migrate` locally first.
- `IG_BOT_ENABLED=false` is a kill switch: the webhook still returns 200 but does nothing. `IG_BOT_DRY_RUN=true` logs what it *would* send without sending.
- There's no `middleware.ts`/`proxy.ts`, so nothing else intercepts the new routes.

*Alternative:* a separate Vercel project (e.g. `bot.djwomp.com`) would give full isolation, at the cost of duplicating the DB, alerts and cron setup. Not worth it given the safeguards above.

### 1.5 Smaller fixes to the brief

- **Instagram app setting:** on @wompbass, *Settings → Messages and story replies → Message controls → Connected tools → Allow access to messages* must be on. Without it, DM webhooks silently never arrive.
- **Comment matching should be whole-word, not substring.** Otherwise a short keyword fires on unrelated comments. Use the same normalization as DMs.
- **Use a quick-reply button in private replies** (e.g. "send it 🔊"). A tap counts as a DM from the fan, which opens the 24-hour window and moves the thread out of Requests. It's also what makes the release flow in §2 work for commenters.
- **Our own comment replies come back as webhook events.** `reel_insights` posts approved public replies, and those fire `comments` events from @wompbass. Filter on `from.id` = our account ID.
- **Other DM events to ignore:** edits, deletes, attachment-only messages and reactions. Story replies with a keyword can be treated as DMs.
- **Privacy page:** `/privacy` currently says we never store an Instagram user ID. The bot stores IGSIDs (Instagram-scoped user IDs), so the page needs a section on the bot and how to request deletion. App Review checks this too.
- **Crons on Hobby run at most once a day, and only roughly on the hour.** That's fine for token refresh. Release sends need a manual trigger as well (§2).
- The site's existing refresh code (`lib/instagram-token-refresh.ts`) sends its token in the query string. That's pre-existing and unrelated, so leave it for a separate cleanup. The bot's own code uses `Authorization: Bearer`. *Verify* that `refresh_access_token` accepts the header. If it doesn't, keep the query param and redact URLs from errors, as `redactTokens()` already does.

## 2. How the two modes work

Each keyword has `mode: "now"` or `mode: "release"`.

### `now`: send the link right away
DM keyword, or comment keyword followed by a private reply → send the approved text with the link. Done.

### `release`: confirm now, deliver on release
Config adds `release_at` (ISO time with timezone), `confirm_text`, `release_text` and an optional `presave_url`.

1. **Before `release_at`**, a keyword DM or comment gets `confirm_text`. Store `(igsid, keyword)` as a subscriber and record the fan's last inbound message time.
   - Comment path: the private reply carries `confirm_text` plus a quick-reply button. Tapping it opens the window.
   - The confirmation should give the fan a path that doesn't depend on us. The pre-save link handles release-day delivery itself.
2. **When `release_at` arrives**, the same keyword switches to sending `release_text` right away. So the release-day post ("comment DONTSTOP") just works with no config change.
3. **Release send job**, triggered by the daily cron and also manually by Quin: for each subscriber whose last inbound message is **under 24 hours old**, send `release_text` once. Skip everyone else and count them in the log. That realistically covers people who signed up in the last day, e.g. from a "comment X, it drops tomorrow" post.
4. **Manual trigger:** `POST /api/ig-bot/release/<keyword>`, protected by `CRON_SECRET`. A button in `/admin` can come later.

What this means for Quin: early sign-ups are a pre-save funnel, not a DM list. Run the "comment for the link" push **the day before** release to get release-day DMs.

## 3. Architecture

```
Meta ──POST──▶ /api/ig-bot/webhook ─┬─ verify X-Hub-Signature-256 (raw body, IG_BOT_APP_SECRET)
                                    ├─ parse entries → events
                                    ├─ return 200
                                    └─ after(): for each event
                                         dedupe (insert ig_bot_events ON CONFLICT DO NOTHING)
                                         match keyword (lib/ig-bot/keywords.ts)
                                         throttle (same igsid+keyword within 24h → skip)
                                         claim send row (status=sending) → call Send API → sent/failed/unknown
                                         log one line
vercel cron (daily) ─▶ /api/ig-bot/cron/daily ─ refresh token if >24h old · run due release sends · prune >8d events
```

- **Route config:** `runtime = "nodejs"` and `dynamic = "force-dynamic"`. Read the body with `await req.text()` before parsing JSON. Compare signatures with `safeEqual()` from `lib/crypto-utils.ts`.
- **At most once:** the send row is written as `sending` **before** the API call. A timeout or network error marks it `unknown` and it's never retried, which matches the brief's rule.
- **Alerts:** failures post to the existing Discord webhook, prefixed `[ig-bot]`.

### Files

| File | Purpose |
| --- | --- |
| `db/migrations/0004_ig_bot_token.sql` (done) | `ig_bot_token`. Later phases add `ig_bot_events`, `ig_bot_sends`, `ig_bot_contacts` and `ig_bot_subscribers` in their own additive migrations, when the code that uses them lands |
| `lib/ig-bot/config.ts` | Checked-in keyword map (typed, validated at build) |
| `lib/ig-bot/keywords.ts` | Normalize text and match keywords (pure functions, unit tested) |
| `lib/ig-bot/webhook.ts` | Signature check and payload → typed events |
| `lib/ig-bot/graph.ts` | Send API client (Bearer header, error codes → outcome) |
| `lib/ig-bot/store.ts` | DB access (dedupe, throttle, sends, subscribers, token) |
| `lib/ig-bot/release.ts` | Release-send job |
| `app/api/ig-bot/webhook/route.ts` | GET handshake and POST events |
| `app/api/ig-bot/oauth/{start,callback}/route.ts` (done) | Token mint for Music Ad Creator. `/start` requires an admin session (no env flag to forget to turn off); the callback checks the state cookie and that the token belongs to `IG_BOT_ACCOUNT_ID`, stores it encrypted, and never displays it |
| `app/api/ig-bot/cron/daily/route.ts` | Refresh, release sends and pruning (`authorizeCronRequest`) |
| `app/api/ig-bot/release/[keyword]/route.ts` | Manual release trigger |
| `lib/ig-bot/*.test.ts` | `node:test`, same style as `lib/gate-flow.test.ts` |

### Env vars (all new)

`IG_BOT_APP_ID` (990108593430393), `IG_BOT_APP_SECRET`, `IG_BOT_VERIFY_TOKEN`, `IG_BOT_ACCOUNT_ID` (the @wompbass IG user ID), `IG_BOT_TOKEN_KEY` (optional; the stored token is encrypted with a key derived from `GATE_SESSION_SECRET` by default), `IG_BOT_ENABLED`, `IG_BOT_DRY_RUN`, `IG_BOT_THROTTLE_HOURS` (optional, default 24), optional `IG_BOT_OAUTH_REDIRECT_URI` and `IG_BOT_GRAPH_VERSION`. Reused: `DATABASE_URL`, `CRON_SECRET`, `DISCORD_ALERT_WEBHOOK_URL`.

### Keyword config shape

```ts
{
  keyword: "dontstop",
  aliases: ["dont stop"],
  mode: "release",
  release_at: "2027-01-16T00:00:00-08:00",
  confirm_text: "…approved by quin…",
  release_text: "…approved by quin…",
  presave_url: "https://…",
  triggers: { dm: true, comment: true },
  media_ids: ["…"],          // optional: limit comment triggers to these posts
  public_reply: null,        // only an exact approved string turns this on
}
```

## 4. Build order

**Phase 0: checks, read-only (~½ day)**
- Chrome, Meta portal (per the brief's checklist): app mode, Standard vs Advanced access for `_manage_messages` / `_manage_comments`, webhook config, roles, App Review status, and whether the app has a data-deletion URL.
- The "Allow access to messages" toggle on @wompbass.
- Confirm `DATABASE_URL` is set in Vercel production and check the plan (Hobby or Pro).
- **If Advanced Access is missing, start App Review right away.** It's the long pole (days to weeks) and only blocks public fans, not building or testing with role accounts.

**Phase 1: foundation (code done 2026-12-08, branch `instagram-keyword-bot`)**
- Migration, env vars, the OAuth mint route and the stored token. Quin mints the token. Daily refresh cron.
- Live: token minted for @wompbass on 2026-12-08 (production log `[ig-bot] token minted for @wompbass; ~60 days`).

**Phase 2: webhook in dry-run (live 2026-12-08)**
- GET/POST handler, signature check, event parsing, logging only.
- With Quin's OK: save the callback URL and verify token in the dashboard, subscribe `messages` + `comments`, and call `POST /me/subscribed_apps`.
- Watch real events arrive in Vercel logs.
- Live: callback saved and verified, `messages` + `comments` subscribed, and a DM from tester `plead___the___fifth` logged as `[ig-bot] dm … chars=11` (2026-12-08).

**Phase 3: `now` mode live (code done 2026-12-08, branch `ig-bot-phase-3`)**
- DM replies, comment private replies, dedupe, throttle.
- Test with a role account, then a non-role friend account.
- First keyword, approved by Quin: **DONTSTOP**, on DMs and comments on all posts. DM text and three public replies (one picked at random, posted only after the private reply succeeds) are in `lib/ig-bot/config.ts`.
- Changes from the plan above, at Quin's direction:
  - Matching is **case-insensitive substring**, not whole-word ("any message or comment containing the text DONTSTOP"). Fine for a long, unusual keyword; revisit for short ones.
  - **No quick-reply button** on the private reply for now; it isn't needed for `now` mode. Add it with release mode (§2), where it opens the 24-hour window.
  - Public replies are on, with Quin's three exact strings.
  - Throttle is per person + keyword + **channel** (24 h), so a commenter who misses the private reply in Requests can still DM the keyword.
- Tables: `ig_bot_sends` (migration 0005) does dedupe, throttle and outcomes in one table; separate `ig_bot_events` wasn't needed, because only keyword matches are stored.

**Phase 4: `release` mode**
- Subscribers, confirmation text, automatic switch at `release_at`, release job plus manual trigger, and a dry-run of the release job first.

**Phase 5: docs**
- README section (setup, env vars, how to add a keyword), the token-owner note in both READMEs, and the `/privacy` update.

Done-when criteria are the brief's list, plus: release mode sends exactly once to in-window subscribers and logs how many were skipped.

## 5. Questions for Quin

1. Real keywords and exact text: for `now` keywords, the reply. For `release` keywords, the confirmation, the release-day text, the pre-save link and the release time with timezone.
2. Are you OK with the 24-hour limit as described in §2 (early sign-ups get a pre-save link, and release-day DMs only reach fans active in the last day)?
3. Public reply on keyword comments: yes or no, and the exact text if yes.
4. Comment triggers on all posts, or only specific reels per keyword?
