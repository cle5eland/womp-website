/**
 * The bot's keywords and the exact text it sends for each.
 *
 * Every string here was approved word for word by Quin. The bot never writes
 * or changes text; to change what it says, edit this file and deploy.
 *
 * Pure data, no imports, so tests can load it with `node --test`.
 */

export type KeywordRule = {
  /** Matched anywhere in a DM or comment, ignoring case. */
  keyword: string;
  /** Sent as a DM: a reply to a DM, or a private reply to a comment. */
  dmText: string;
  triggers: { dm: boolean; comment: boolean };
  /**
   * Public replies under a keyword comment, one picked at random, posted only
   * after the DM went through. Empty means no public reply.
   */
  publicReplies: readonly string[];
};

export const KEYWORDS: readonly KeywordRule[] = [
  {
    keyword: "dontstop",
    dmText:
      "Yo thanks for the support! Here's the new tune: https://hypeddit.com/wompbass/dontstop",
    triggers: { dm: true, comment: true },
    publicReplies: [
      "sent 💜",
      "gotchu, check your DMs 💜",
      "eyy thanks for the support, sent! 💜",
    ],
  },
];
