import type { Metadata } from "next";
import Link from "next/link";

import { bookingEmail, businessNotice } from "@/lib/epk-data";

export const metadata: Metadata = {
  title: "Privacy",
  description:
    "What djwomp.com collects when you use a download gate, pre-save a release on Spotify or message @wompbass on Instagram, why, and how to have it removed.",
};

/**
 * Privacy notice. Required rather than optional: the SoundCloud API Terms of
 * Use oblige any app that processes user personal data to publish one, and the
 * download gates collect a name, an email and a SoundCloud handle. It is also
 * the privacy policy URL of the "womp" Meta app (the Instagram keyword bot,
 * lib/ig-bot), and Meta's data-deletion instructions link to #removing-your-data.
 * Spotify's Developer Terms require one too, for pre-saves (#spotify-pre-saves).
 *
 * Keep this page factually in step with the code. If the gate or the bot
 * starts storing something new, it belongs here.
 */
export default function PrivacyPage() {
  const contact = process.env.PRIVACY_CONTACT_EMAIL ?? null;

  return (
    <>
      <div className="grain" aria-hidden />
      <main className="relative z-10 mx-auto w-full max-w-2xl px-5 py-16 sm:px-8">
        <Link
          href="/"
          className="text-[10px] uppercase tracking-[0.25em] text-zinc-500 hover:text-white"
        >
          ← womp
        </Link>

        <h1 className="font-display mt-4 text-4xl leading-none text-white sm:text-5xl">
          Privacy
        </h1>
        <p className="mt-3 text-[11px] uppercase tracking-[0.25em] text-zinc-600">
          Downloads, Spotify pre-saves and Instagram messages
        </p>

        <div className="mt-10 space-y-8 text-sm leading-relaxed text-zinc-400">
          <Section title="What this covers">
            <p>
              This page describes what happens when you use a free download page
              on this site, when you pre-save a release on Spotify, and when
              you message or comment on{" "}
              <span className="text-zinc-300">@wompbass</span> on Instagram and
              get an automatic reply. The rest of the site does not collect
              anything about you.
            </p>
            <p>
              {businessNotice} Contact:{" "}
              <a
                href={`mailto:${bookingEmail}`}
                className="text-[color:var(--accent)] hover:underline"
              >
                {bookingEmail}
              </a>
              .
            </p>
          </Section>

          <Section title="Download pages: what we collect">
            <ul className="space-y-2">
              <Item>
                The first name and email address you type into the form. That is
                how we recognise you if you come back for the same download.
              </Item>
              <Item>
                Your SoundCloud username and account identifier, if you connect
                SoundCloud for a like, repost, comment, or follow step.
              </Item>
              <Item>
                A timestamp for each step you complete — including when you
                confirm a Spotify or Instagram follow — and a count of how many
                times you downloaded the file.
              </Item>
              <Item>
                Your agreement to receive occasional emails about new music and
                shows, which is required to continue. You can unsubscribe any
                time.
              </Item>
            </ul>
          </Section>

          <Section title="Download pages: what we do not collect">
            <ul className="space-y-2">
              <Item>
                Your SoundCloud password. The connection uses SoundCloud&apos;s
                own sign-in, and we never see it.
              </Item>
              <Item>
                Your SoundCloud access token. It is held in an encrypted cookie
                in your browser for about an hour and never written to our
                database.
              </Item>
              <Item>
                Anything else from your SoundCloud account — we do not read your
                library, your followers, or your listening history.
              </Item>
              <Item>
                A Spotify or Instagram login, user id, or access token. Those
                steps only open the profile in a new tab; we record that you
                confirmed the step, not who you are on those platforms.
              </Item>
            </ul>
          </Section>

          <Section title="Actions on your SoundCloud account">
            <p>
              A download page can like, repost, comment on, or follow on your
              behalf. Each of those happens only when you press that specific
              button, one action per press. We never post a comment you did not
              write yourself, and there is no button that performs several
              actions at once. You can undo any of them from SoundCloud at any
              time, and you can revoke this site&apos;s access entirely in your
              SoundCloud account settings.
            </p>
          </Section>

          <Section title="Download pages: Spotify and Instagram steps">
            <p>
              If a download asks you to follow on Spotify or Instagram, we send
              you to the artist&apos;s profile. Follow happens on that platform,
              not in our app. Coming back and pressing &quot;I followed&quot; is
              how we mark that step done. We cannot see whether you actually
              followed.
            </p>
          </Section>

          <Section title="Spotify pre-saves" id="spotify-pre-saves">
            <p>
              When you press &quot;Pre-save on Spotify&quot;, Spotify asks you
              to let this site add to your library. When the release comes out
              we use that once, to save that one release, and nothing else. We
              can&apos;t see your library, playlists, listening history or
              password, and we never follow anyone for you. Until then we store:
            </p>
            <ul className="space-y-2">
              <Item>Your Spotify account ID, so you are only added once.</Item>
              <Item>
                The access Spotify gives us (a &quot;refresh token&quot;),
                encrypted.
              </Item>
              <Item>
                Which release you pre-saved and when, and whether saving it has
                worked. A cookie in your browser remembers which pre-save is
                yours.
              </Item>
            </ul>
            <p>
              Your account ID and access are deleted as soon as the release is
              saved, or once it is clear it can&apos;t be. What is left is a
              record that someone pre-saved, with nothing that says who.
            </p>
            <p>
              To cancel, press &quot;Cancel pre-save&quot; on the same page,
              which deletes all of it straight away. On another device, press
              the pre-save button again first and the cancel link will appear.
              You can also remove this site&apos;s access in your{" "}
              <a
                href="https://www.spotify.com/account/apps/"
                className="text-[color:var(--accent)] hover:underline"
              >
                Spotify account settings
              </a>
              .
            </p>
          </Section>

          <Section title="Instagram auto-replies" id="instagram">
            <p>
              @wompbass uses an app called <span className="text-zinc-300">womp</span>,
              connected through Meta&apos;s Instagram API, to reply automatically
              when you send a keyword (for example DONTSTOP) in a DM or a comment.
              The reply is a DM with a link, and for a comment also a short public
              reply under it. Every reply is written in advance by womp; nothing is
              generated, and the app only ever replies to something you sent first.
            </p>
            <p>When a DM or comment contains a keyword, we store:</p>
            <ul className="space-y-2">
              <Item>
                The ID Instagram assigns to your account for @wompbass only (a
                number, not your username), the ID of your message or comment,
                which keyword it was, and whether the reply went out.
              </Item>
              <Item>
                The time it happened. These records are deleted automatically
                after 8 days. They exist so you are answered once, not every time
                Instagram resends the same notification.
              </Item>
            </ul>
            <p>
              We do not store the text of your messages or comments, your
              username, profile, followers, or anything else from your account,
              and the app cannot post or message as you. Messages without a
              keyword are not stored at all. Our host&apos;s request logs briefly
              record the same IDs and the length of each message, never the
              text, and are deleted within a day.
            </p>
            <p>
              The same app also reads @wompbass&apos;s own profile counts
              (followers, following, number of posts) for this site&apos;s press
              kit. Those are totals and contain nothing about individual people.
            </p>
          </Section>

          <Section title="How long we keep it">
            <p>
              Instagram auto-reply records are deleted after 8 days. Spotify
              pre-save access is deleted when the release is saved, and never
              kept longer than 180 days. If you start
              a download and do not finish, the partial record is deleted
              automatically after 30 days. If you complete a download, we
              keep the record so you can come back and download the file again,
              and so we can email you about new music. You can unsubscribe any
              time.
            </p>
          </Section>

          <Section title="Who else sees it">
            <p>
              The site runs on Vercel and stores this data in a hosted Postgres
              database; both act as processors on our behalf. We do not sell your
              data and we do not share it with anyone for advertising.
            </p>
          </Section>

          <Section title="Removing your data" id="removing-your-data">
            <p>
              You can ask us to delete everything we hold about you, or to send
              you a copy. Instagram auto-reply records delete themselves after 8
              days; to have them removed sooner, DM @wompbass or use the contact
              below.{" "}
              {contact ? (
                <>
                  Email{" "}
                  <a
                    href={`mailto:${contact}`}
                    className="text-[color:var(--accent)] hover:underline"
                  >
                    {contact}
                  </a>{" "}
                  and we will action it.
                </>
              ) : (
                <>
                  Get in touch through any of the links on the{" "}
                  <Link href="/" className="text-[color:var(--accent)] hover:underline">
                    homepage
                  </Link>{" "}
                  and we will action it.
                </>
              )}{" "}
              Unsubscribing from emails is a single click in any email we send.
            </p>
          </Section>
        </div>
      </main>
    </>
  );
}

function Section({
  title,
  id,
  children,
}: {
  title: string;
  id?: string;
  children: React.ReactNode;
}) {
  return (
    <section id={id} className="scroll-mt-8">
      <h2 className="text-[10px] font-medium uppercase tracking-[0.3em] text-zinc-500">
        {title}
      </h2>
      <div className="mt-3 space-y-3">{children}</div>
    </section>
  );
}

function Item({ children }: { children: React.ReactNode }) {
  return (
    <li className="flex gap-3">
      <span aria-hidden className="mt-2 h-1 w-1 shrink-0 bg-[color:var(--accent)]" />
      <span>{children}</span>
    </li>
  );
}
