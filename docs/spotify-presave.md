# Spotify pre-saves

A fan connects Spotify at `/presave/<slug>` before a release. Once it's out, an
hourly job saves it to their library and deletes their sign-in.

## Who can use it

Spotify's tiers since December 2026 ([overview](https://developer.spotify.com/business)):

- **Personal** (now): the app's owner plus five people added in the Spotify
  dashboard. Anyone else can sign in, but gets "only open to testers".
- **Business** (applied for with `docs/spotify-business-application.md`):
  everyone. The Client ID stays the same, so nothing here changes on approval.

## Setup

1. Spotify dashboard → the app → Settings: add the redirect URI
   `https://www.djwomp.com/api/spotify/callback`. For local work add
   `http://127.0.0.1:3000/api/spotify/callback` too.
2. Same app → User Management: add up to five testers, each with the email on
   their Spotify account.
3. Production already needs `SPOTIFY_CLIENT_ID`, `SPOTIFY_CLIENT_SECRET`,
   `DATABASE_URL` and `GATE_SESSION_SECRET`. Nothing new is required.

## Running one

1. `/admin/presaves` → New pre-save. Add the Spotify album link or the UPC from
   the distributor. The album must be by `SPOTIFY_ARTIST_ID`.
2. Tick Live and share `/presave/<slug>`. This can be at most 170 days before
   release, because Spotify sign-ins expire after 180.
3. On release day the job runs at about five past every hour. "Save released
   now" on the admin page does the same thing immediately.

If the album still isn't found two hours after midnight New York time, it posts
once to `DISCORD_ALERT_WEBHOOK_URL`. It also posts if a run stops because of
something other than a rate limit.

## Rules this keeps to

- **One permission:** `user-library-modify`, which can add but not read. No
  following: Spotify's policy bans raising follow counts by automation, and it
  needs a separate permission.
- **One use:** the save the fan asked for. Saving future releases automatically
  would need its own consent and its own mention in the application.
- **Never a condition or a reward.** It isn't a download-gate step, and shouldn't
  become one: the policy also bans paying for or rewarding plays and follows.
- **Sign-ins don't outlive their purpose.** The account ID and refresh token are
  wiped when the save finishes, fails for good, or is cancelled. A check in
  `0008_presaves.sql` makes the database refuse a finished row that has them.
- Cover art is shown uncropped, with nothing on top of it.

## How the job behaves

`app/api/presave/release/route.ts` runs on Vercel Schedules as a private
function with no public URL. For each fan it refreshes the token and calls
`PUT /v1/me/library`.

| Spotify says | What happens |
| --- | --- |
| Saved | Marked saved, sign-in wiped |
| `invalid_grant` (revoked or expired) | Marked failed, sign-in wiped |
| 429, or our credentials are wrong | Run stops; next hour continues |
| Anything else | Retried hourly, up to 24 times, then failed and wiped |

Runs can overlap or repeat safely: rows are locked while in use, and saving the
same album twice changes nothing.
