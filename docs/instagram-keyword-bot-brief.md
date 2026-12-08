# Brief: Instagram keyword auto-reply webhook (free ManyChat replacement)

## What we're building

A small webhook on djwomp.com (Vercel) that watches the Instagram account **@wompbass**. When someone **DMs a keyword** or **comments a keyword on a post or reel**, it sends them a DM with a link or other preset text. That's it: the same core feature as ManyChat's keyword and comment-to-DM flows, built on Meta's official Instagram API with Instagram Login, so it costs nothing.

**Out of scope for v1:** AI-written replies, multi-step flows, broadcasts, or messaging anyone who hasn't messaged or commented first. Meta's rules don't allow the last one anyway.

## Context

- **Artist:** womp (Quin), a Seattle dubstep artist. Instagram: @wompbass.
- **Meta app:** reuse **"Music Ad Creator"**. It's already **published (Live)** and has the DM permissions. It's the same app the `~/code/reel_insights` project uses for reel insights and comments. That README calls it "the womp website's Meta app" and its `.env.example` has Instagram app ID `990108593430393`. Confirm in the developer portal that this is the "Music Ad Creator" app before using it.
- **Hosting:** djwomp.com is a Vercel project deployed from GitHub, with the code in `~/code/womp-website`. Add the webhook there as an API route, for example `/api/instagram/webhook`. Note that the website's own env already uses a different Instagram app ID (`INSTAGRAM_APP_ID` etc.) for its own login. Don't reuse or overwrite those; give this feature its own clearly named env vars.
- **Existing token setup:** `reel_insights` runs hourly on Quin's Mac. It holds a long-lived Instagram User token for @wompbass in `data/ig_token.json` and refreshes it weekly. Its `scripts/setup_instagram_auth.py` requests `instagram_business_basic`, `_manage_insights`, `_manage_comments` and `_manage_messages`.

## How it should work

### 1. Webhook endpoint

- **GET** is Meta's verification handshake: if `hub.mode=subscribe` and `hub.verify_token` matches our env var, return `hub.challenge` as plain text. Otherwise return 403.
- **POST** receives events:
  - Check `X-Hub-Signature-256` (an HMAC-SHA256 of the **raw** request body, keyed with the Instagram app secret) before doing anything else. If it doesn't match, return 403.
  - Return 200 quickly. Meta retries deliveries that fail or time out, so make the handling idempotent.
- **Subscribe to these fields:** `messages` and `comments`. Set this in the app dashboard's webhook settings, and also turn on the account subscription with `POST https://graph.instagram.com/<version>/me/subscribed_apps?subscribed_fields=messages,comments`.

### 2. DM keyword → reply

- On a `messages` event, read the text and normalize it (trim, lowercase, strip punctuation and emoji). Then check it against the keyword map.
- **Ignore** echo messages (`is_echo`, which are our own sends), messages from @wompbass itself, reactions, read receipts and story mentions.
- If it matches, send `POST https://graph.instagram.com/<version>/me/messages` with `{"recipient":{"id":"<IGSID>"},"message":{"text":"..."}}`. We're inside the 24-hour window because they just messaged us.
- If nothing matches, **do nothing**. The message stays in the inbox for Quin to answer himself. Don't send an "I didn't understand" reply.

### 3. Comment keyword → private DM

- On a `comments` event, if the comment text contains a keyword (and the comment isn't from @wompbass), send a **private reply**: `POST https://graph.instagram.com/<version>/me/messages` with `{"recipient":{"comment_id":"<COMMENT_ID>"},"message":{"text":"..."}}`.
- **Limits:** only one private reply per comment, sent within 7 days of the comment. It lands in the person's main inbox if they follow @wompbass, and in their message Requests folder if they don't.
- **No public comment reply by default.** Quin's rule is that nothing gets posted publicly without his explicit approval. If he approves a fixed public reply text (for example "sent it to your dms"), add a config flag to turn it on, using only that exact approved text.
- Optional: limit comment triggers to specific media IDs per keyword (for example, one keyword only on the "Don't Stop" promo reel).

### 4. Keyword config

- A single checked-in config file mapping each keyword (with optional aliases) to its reply text, plus optional settings: `media_ids` (comment triggers only), `dm` (on/off) and `comment` (on/off).
- **Reply text is written or approved by Quin.** The bot sends only these exact strings and never generates text. House style: all lowercase, casual, no hashtags, one link per reply.
- Placeholder entries until Quin supplies the real ones, for example:
  - `dontstop` → pre-save link for the upcoming single "Don't Stop"
  - `playlist` → https://open.spotify.com/playlist/2RbHlwUrlNcF3WSY49gqgG ("Songs that go womp")

### 5. Dedupe and spam guard

- Store handled IDs (DM message `mid` and comment `id`) so a webhook retry never sends twice. Use Vercel KV/Upstash or Edge Config, whichever the project already has or can add for free. Expire entries after about 8 days.
- Per user: don't send the same keyword's reply to the same IGSID more than once in 24 hours.
- Respect rate limits, and handle Meta error codes without retry loops. Never retry a send that may already have gone through.

### 6. Token

- The webhook needs a long-lived Instagram User token for @wompbass with `instagram_business_manage_messages` and `instagram_business_manage_comments`.
- Pick **one** place that owns refreshing it. Recommended: store it server-side (KV, or Edge Config) and refresh it with a Vercel cron job, since once a day is enough and works on the free plan. Long-lived tokens expire after 60 days and can be refreshed once they're more than 24 hours old (`GET https://graph.instagram.com/refresh_access_token?grant_type=ig_refresh_token`).
- **Avoid two refreshers fighting over one token.** Either `reel_insights` keeps its own separate token, or it reads the shared one. Decide this and write it down in both READMEs.
- **Secrets:** `IG_APP_SECRET`, `IG_WEBHOOK_VERIFY_TOKEN` and the token go only in Vercel env or the store. Never log them. Send tokens in an `Authorization: Bearer` header, not in the URL query string; request errors print the full URL, and a token in the query would end up in the logs.

### 7. Logging

Log one line per event: type, keyword matched (or none), action taken and result. No tokens and no full message bodies beyond the matched keyword.

## Things that might bite (verify, don't assume)

1. **Access level.** Standard Access only covers people with a role on the app. The app is Live, but webhooks for DMs from the **general public** may still need **Advanced Access** for `instagram_business_manage_messages` (and `_manage_comments`), which means App Review. Meta offers a lighter review path for apps that only process messages for their own business. **Test with a friend's account that has no role on the app.**
2. **Inbox side effect.** Conversations the bot replies to move to the **General** folder of @wompbass's inbox, regardless of inbox settings.
3. **Webhook payloads differ** between Instagram Login and Facebook Login apps. Use the Instagram Login docs.
4. **Pinned or older posts:** comment webhooks fire for any of the account's media, so filter by `media_ids` where that matters.

## Using the browser to check the Meta developer portal

When something needs confirming in the portal (app mode, permissions and access levels, webhook settings, app ID, roles, App Review status), use **Claude in Chrome**, which is Quin's real Chrome and already signed in:

1. Open https://developers.facebook.com/apps/ and pick **Music Ad Creator**. If it isn't signed in, stop and ask Quin to sign in himself. **Never type or request his password.**
2. Check and report:
   - **App Mode:** should be Live/Published.
   - **Use cases → Instagram API → Permissions and features:** whether `instagram_business_manage_messages` and `instagram_business_manage_comments` are added, and whether they have **Standard or Advanced** access.
   - **API setup with Instagram login:** the Instagram app ID; the **Webhooks** section (callback URL, verify token, subscribed fields `messages` and `comments`); and that @wompbass is connected.
   - **App Roles:** who has a role (affects Standard Access testing).
   - **App Review → Requests:** any pending or approved requests.
3. **Read-only by default.** Ask Quin before changing anything: saving the webhook callback URL, subscribing fields, adding permissions, or submitting App Review. Tell him exactly what you'll change, and wait for a yes.
4. **Secrets:** don't copy the app secret or tokens into chat or logs. Have Quin paste the Instagram app secret into Vercel env himself. Alternatively, with his OK, set it through the Vercel CLI without printing it.

## Done when

- [ ] Meta's dashboard verifies the callback URL, and `messages` and `comments` are subscribed.
- [ ] A DM of a configured keyword from a **non-role** account gets the right reply within seconds. A non-matching DM gets no reply.
- [ ] A keyword comment from a non-role account gets exactly one private DM, and no public reply unless that's turned on.
- [ ] A replayed webhook (same payload twice) sends only once.
- [ ] A request with a bad signature is rejected.
- [ ] Token refresh is automated, with one documented owner.
- [ ] README covers setup, the env vars, and how Quin adds a keyword.

## Open questions for Quin

1. The real keywords and the exact reply text for each.
2. Should a keyword comment also get a public reply? If so, what exact text?
3. Should comment triggers apply to all posts, or only specific reels per keyword?

## Separate: fixes for `reel_insights` (optional, same session)

1. Move the token from the query string to an `Authorization` header in `_get` and `_post`. A network error currently logs the full URL, token included.
2. Retry `requests.ConnectionError` in `_get`. A connection reset currently skips the comments step for that hour.
3. In `post_approved`, before posting, check whether the comment already has a reply from @wompbass, so a failed Notion update can't cause a duplicate public reply.
