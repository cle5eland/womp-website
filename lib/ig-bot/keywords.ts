import type { KeywordRule } from "./config";

/**
 * Keyword matching for the bot. Pure, so `node --test` loads it directly.
 */

export type Channel = "dm" | "comment";

/**
 * Case- and width-insensitive form of a text: NFKC folds look-alike forms
 * (full-width letters, ligatures) into plain ones before lowercasing.
 */
export function normalize(text: string): string {
  return text.normalize("NFKC").toLowerCase();
}

/**
 * The first rule whose keyword appears anywhere in `text` (ignoring case) and
 * that is switched on for `channel`, or null.
 */
export function matchKeyword(
  text: string,
  channel: Channel,
  rules: readonly KeywordRule[],
): KeywordRule | null {
  const haystack = normalize(text);
  for (const rule of rules) {
    if (!rule.triggers[channel]) continue;
    const needle = normalize(rule.keyword).trim();
    if (needle && haystack.includes(needle)) return rule;
  }
  return null;
}

/** One of the rule's public replies at random, or null if it has none. */
export function pickPublicReply(
  rule: KeywordRule,
  random: () => number = Math.random,
): string | null {
  const options = rule.publicReplies;
  if (options.length === 0) return null;
  const index = Math.min(Math.floor(random() * options.length), options.length - 1);
  return options[index];
}

/**
 * Checks the keyword list at load time, so a bad edit fails tests and the
 * build instead of misbehaving live.
 */
export function validateRules(rules: readonly KeywordRule[]): string[] {
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const rule of rules) {
    const key = normalize(rule.keyword).trim();
    if (!key) problems.push("a keyword is empty");
    if (seen.has(key)) problems.push(`duplicate keyword "${rule.keyword}"`);
    seen.add(key);
    if (!rule.dmText.trim()) problems.push(`"${rule.keyword}" has no DM text`);
    // Meta's limit for a text DM is 1000 characters.
    if (rule.dmText.length > 1000) problems.push(`"${rule.keyword}" DM text is over 1000 characters`);
    if (rule.publicReplies.some((r) => !r.trim())) {
      problems.push(`"${rule.keyword}" has an empty public reply`);
    }
    // Our own replies must never trigger the bot again.
    for (const reply of rule.publicReplies) {
      if (rules.some((r) => normalize(reply).includes(normalize(r.keyword)))) {
        problems.push(`a public reply for "${rule.keyword}" contains a keyword`);
      }
    }
  }
  return problems;
}
