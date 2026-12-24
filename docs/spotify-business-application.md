# Spotify Business tier application (draft)

Apply at https://developer.spotify.com/business/apply, signed in to the Spotify
account that owns the app. The form has four steps: Business, Use Case, Scopes &
Evidence, and Review. Step 1 below matches the form as of December 24, 2026. The
later steps only open once step 1 is filled in, so their questions may differ
from the headings here. This repo is public: don't add the
EIN, a home address or the EIN letter to this file.

## Before applying

- [ ] The site is deployed with the business name in the footer and on
      `/privacy`. It should match the EIN letter exactly.
- [ ] The scraping removal is live.
- [ ] Redirect URI and testers are set up (`docs/spotify-presave.md`), and at
      least one real pre-save has gone through, start to finish.
- [ ] A pre-save page is live, so reviewers can open it.
- [ ] The EIN confirmation letter is at hand.
- [ ] The app's name, description and website in the Spotify dashboard describe
      womp. It was made for an older project called "The Web".

## Step 1: Business

| Field | Answer |
| --- | --- |
| App | The one whose Client ID the site uses |
| Country of registration | United States |
| Registered business name | Cleveland Thompson V, exactly as on the EIN letter |
| Business registration or tax ID | The EIN (type it in; don't save it here) |
| Business website | https://www.djwomp.com |
| Registered address | The address on the EIN letter |
| First and last name | As on the EIN letter |
| Business email address | An inbox at djwomp.com that you can open |

The email gets a verification message from Persona, Spotify's verification
provider: `no-reply@eu.frompersona.com` or `no-reply@frompersona.com`.

If anything asks for the business type, it's a sole proprietorship, not a
company or an LLC. womp is the artist name.

## What are you building?

> djwomp.com is the official website of womp, an electronic music artist. We'd
> like fans to be able to pre-save womp's own upcoming releases. A fan connects
> Spotify before the release date, and on release day we save that one release
> to their library. It only covers womp's own music and is free to use. It isn't
> offered to other artists or businesses.

## How will people use it?

> 1. A fan opens a page such as djwomp.com/presave/next-single, which shows the
>    release and its date.
> 2. They press "Pre-save on Spotify". The page explains what we'll do, and
>    Spotify asks for their permission.
> 3. The page confirms the pre-save and offers a cancel button, which deletes
>    their Spotify sign-in from our database immediately.
> 4. On release day we save the release to their library with one API call, then
>    delete their account ID and refresh token.
> 5. The page then links to the release on Spotify.
>
> A pre-save is never required for, or rewarded with, anything else.

## Which permissions, and why?

> **user-library-modify** only. It's needed to save the release to the library
> of a fan who asked for it (PUT /v1/me/library, one album per pre-save).
>
> We don't request permission to read libraries, follow artists, change
> playlists, read listening history or control playback.

## Which endpoints?

> - Authorization Code flow with PKCE, and refreshing the token on release day
> - GET /v1/me, for the account ID, so a fan is only added once
> - PUT /v1/me/library, to save the release
> - GET /v1/albums/{id} and GET /v1/search by UPC, to confirm the release is out
>   and is by womp
> - GET artist and top tracks for womp's public profile, shown on the press kit

## How do you store and protect user data?

> Until release day we store the fan's Spotify account ID, their refresh token
> encrypted with AES-256-GCM, and which release they pre-saved. Both the account
> ID and the token are deleted when the release is saved, when saving fails for
> good, or when the fan cancels. Nothing is sold, shared or used for advertising
> or for training AI models.

## Expected number of users

Fill this in honestly from recent release numbers. Business has no published
minimum.
