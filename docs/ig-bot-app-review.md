# Meta App Review: womp (Unified login)

Draft for submitting the Instagram keyword bot's permissions for Advanced Access.

- App: **womp** (613955237848177), business portfolio **Womp** (verified).
- Login: Facebook Login for Business, configuration **womp keyword bot** (1688335412826506).
- Permissions requested: `instagram_basic`, `instagram_manage_messages`, `instagram_manage_comments`. Nothing else.

Before you submit, check:

- [ ] Business verification shows complete in the portfolio.
- [ ] App settings → Basic: Privacy Policy URL is `https://www.djwomp.com/privacy`.
- [ ] User data deletion: instructions URL `https://www.djwomp.com/privacy#removing-your-data`.
- [ ] App icon, category, and contact email are filled in.
- [ ] The privacy page's Instagram section matches the three permissions: profile counts only, no post insights. Reviewers compare the privacy policy against what you request.

---

## App description (used on several screens)

> womp is the in-house app for the music artist Womp (@wompbass on Instagram) and his website, djwomp.com. It connects only to Womp's own Instagram professional account. When a fan sends a keyword announced in a post (for example "DONTSTOP") in a DM or a comment, womp replies with a DM linking to the new release. For a comment it also posts a short public reply. Every reply is fixed text written by Womp in advance. The app only replies to something the fan sent first, and only once per keyword. It does not store message text. Womp's website also shows the account's follower, following and post counts on its press kit page.

---

## `instagram_basic`

**How the app uses it**

> womp uses instagram_basic to read @wompbass's own profile: the account ID, username, name, profile picture, and follower, following and post counts. That confirms which account was connected during login, so replies are only ever sent from @wompbass. The counts appear on the artist's press kit page at https://www.djwomp.com/epk. instagram_basic is also required by the messaging and comment permissions below. womp reads no other account's profile and no other user data.

**Value to people using the app**

> Womp's press kit shows current, accurate Instagram numbers to promoters and venues without manual updates. The login check means the bot only acts for the account the owner approved.

## `instagram_manage_messages`

**How the app uses it**

> When someone DMs @wompbass a keyword Womp has announced (for example "DONTSTOP"), womp receives the messages webhook and sends one DM back. The DM is fixed text written by Womp: "Yo thanks for the support! Here's the new tune: https://hypeddit.com/wompbass/dontstop". When someone comments the keyword on a post, womp sends that person the same DM as a private reply to the comment (recipient comment_id). womp only replies to a message or comment the person sent first, inside the messaging window. It answers each person once per keyword per hour, and never sends promotions on its own. Messages without a keyword are ignored and not stored. womp keeps only the Instagram-scoped user ID, the message ID, the keyword and whether the reply was sent, and deletes those after 8 days.

**Value to people using the app**

> Fans who ask for the new track get the link instantly, any time of day. Womp doesn't have to answer the same request by hand hundreds of times after a release.

## `instagram_manage_comments`

**How the app uses it**

> womp receives the comments webhook for @wompbass's own posts. When a comment contains an announced keyword, womp posts one short public reply under it (for example "sent 💜"). That tells the fan, and others reading, to check their DMs. womp also needs this permission to send the private-reply DM for that comment. It does not hide, delete or moderate comments, and it never comments on other accounts' posts. It doesn't store comment text.

**Value to people using the app**

> Fans who comment get a visible answer that their link was sent, and other followers learn how to get it themselves.

---

## Testing instructions for the reviewer

> womp acts only on the @wompbass Instagram account; it has no login for the public. To see it work:
>
> 1. From any Instagram account, send a DM to @wompbass containing the word DONTSTOP. Within a few seconds you get a DM reply with a link to hypeddit.com.
> 2. Comment DONTSTOP on any post of @wompbass. You get the same DM, and a short public reply (such as "sent 💜") appears under your comment.
> 3. Messages and comments without the keyword get no reply.
> 4. The follower, following and post counts from instagram_basic appear at https://www.djwomp.com/epk.
>
> The screencast shows the account owner connecting @wompbass through Facebook Login for Business. Only the account owner does this, from an admin page on djwomp.com.

Before you submit, add the reviewer's test account (or "any account") as an Instagram Tester if Meta asks. While the permissions are still at Standard Access, only accounts with a role on the app get replies.

---

## Screencast script (about 2–3 minutes, one recording)

Record in English with captions or on-screen text. Show the browser address bar for each step. Don't show the app secret, tokens or Vercel env values.

1. **Intro (on-screen text, 5 s):** "womp: keyword auto-replies for @wompbass. Permissions: instagram_basic, instagram_manage_messages, instagram_manage_comments."
2. **Login flow (`instagram_basic` and all three permissions):**
   - Sign in at `https://www.djwomp.com/admin/login` (no password shown on screen).
   - Open `https://www.djwomp.com/api/ig-bot/oauth/unified/start`.
   - On Facebook's screen, pause on the permission list long enough to read it, choose the **Womp** portfolio and **@wompbass**, and approve.
   - Show the result page: "Saved a Unified login token for @wompbass … subscribed it to messages and comments webhooks."
3. **DM (`instagram_manage_messages`):** on a phone or a second browser signed in as a tester account, DM @wompbass "dontstop". Show the reply arriving with the hypeddit link. Caption: "womp replies to a keyword DM with fixed text."
4. **Comment (`instagram_manage_comments` + private reply):** as the tester, comment "dontstop" on a @wompbass post. Show the public reply under the comment, then the DM in the tester's inbox. Caption: "womp posts a short public reply and sends the link by DM."
5. **No keyword:** DM something else ("hey!") and show that no reply comes. Caption: "Messages without a keyword are ignored."
6. **Profile counts (`instagram_basic`):** open `https://www.djwomp.com/epk` and point at the Instagram follower count. Caption: "Profile counts read with instagram_basic, shown on the press kit."
7. **Close (on-screen text):** "Replies are fixed text, only answer what the fan sent first, and records are deleted after 8 days. Privacy policy: djwomp.com/privacy."

Tips: wait an hour after a previous test from the same tester, or use a fresh tester, so the per-person throttle doesn't block the reply on camera. Record at 1080p or higher, and keep the full recording uncut so the reviewer can follow it.
