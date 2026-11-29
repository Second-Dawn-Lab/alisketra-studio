// Reads a safety word list (one word or phrase per line, see safety/nudity-words.txt) and finds its words in a text.

export interface WordList {
  /** `null` when the list refuses nothing, which the check treats as broken. */
  blocked: RegExp | null;
  allowed: RegExp | null;
}

/** Between the words of a phrase: spaces or hyphens. */
const BETWEEN = "[\\s\\-]+";
const LETTER = "[\\p{L}\\p{N}_]";

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");

/** Plain text of an entry, with the hyphens and spaces of a phrase. */
const plain = (text: string) =>
  text
    .split(/[\s-]+/)
    .map(escape)
    .join(BETWEEN);

/** One word of an entry, which may hold `[a|b]`, `*` and `{under18}`. */
function word(source: string): { pattern: string; optional: boolean } {
  let optional = false;
  const pattern = source
    .split(/(\[[^\]]*\]|\{under18\}|\*)/)
    .map((part) => {
      if (part === "*") return `${LETTER}*`;
      if (part === "{under18}") return "(?:1[0-7]|0?[0-9])";
      if (!part.startsWith("[")) return plain(part);
      const choices = part.slice(1, -1).split("|");
      if (choices.includes("")) optional = true;
      return `(?:${choices.filter(Boolean).map(plain).join("|")})`;
    })
    .join("");
  return { pattern, optional };
}

/** The pattern of one line. */
function entry(line: string): string {
  // Spaces inside brackets belong to a choice.
  const words = line.match(/(?:\[[^\]]*\]|[^\s[\]-])+/g);
  const left = line.replace(/\[[^\]]*\]/g, "");
  if (!words || /[[\]]/.test(left)) throw new Error(`Cannot read the line “${line}”`);
  const parsed = words.map(word);
  return parsed
    .map(({ pattern, optional }, i) => {
      const last = i === parsed.length - 1;
      // A word that may be left out takes a space along: the one after it, or before it at the end.
      if (optional) return last ? `(?:${BETWEEN}${pattern})?` : `(?:${pattern}${BETWEEN})?`;
      const bringsSpace = i === parsed.length - 2 && parsed[i + 1].optional;
      return last || bringsSpace ? pattern : pattern + BETWEEN;
    })
    .join("");
}

const anyOf = (patterns: string[]): RegExp | null =>
  patterns.length
    ? new RegExp(`(?<!${LETTER})(?:${patterns.join("|")})(?!${LETTER})`, "giu")
    : null;

export function compileList(name: string, text: string): WordList {
  const blocked: string[] = [];
  const allowed: string[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim().toLowerCase();
    if (!line || line.startsWith("#")) continue;
    try {
      if (line.startsWith("!")) allowed.push(entry(line.slice(1).trim()));
      else blocked.push(entry(line));
    } catch (e) {
      throw new Error(`safety/${name}.txt: ${(e as Error).message}`, { cause: e });
    }
  }
  return { blocked: anyOf(blocked), allowed: anyOf(allowed) };
}

/** The listed words and phrases of a text, as written there. Allowed phrases are taken out first. */
export function findIn(list: WordList, text: string): string[] {
  if (!list.blocked) return [];
  // Something that is no part of any word stays in their place, so that what is around them does not join up.
  const rest = list.allowed ? text.replace(list.allowed, " . ") : text;
  return [...rest.matchAll(list.blocked)].map((m) => m[0]);
}
