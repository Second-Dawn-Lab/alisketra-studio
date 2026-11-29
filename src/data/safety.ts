// What the app will not draw, checked on the words that go into a picture. The words are in the text files of the
// safety folder; no setting turns the check off:
//   - no nudity or sexual content (safety/nudity-words.txt), in any prompt and any flow;
//   - named as such when it comes with words about a child or a young age (safety/age-words.txt).
// Clothes are not filtered: everyday clothes and swimwear may be asked for, for every actor. Underwear and lingerie
// are on the nudity list. A word list catches the plain cases only; it is a first line of defence, not a promise.

import ageWords from "../../safety/age-words.txt?raw";
import nudityWords from "../../safety/nudity-words.txt?raw";
import { compileList, findIn, type WordList } from "./wordList.ts";

export type ListName = "nudity-words" | "age-words";

/** A word or phrase of a request, and the list that has it. */
export interface Match {
  text: string;
  list: ListName;
}

/** A refusal. Its message is short and neutral; the matched words are for those who ask for details. */
export class BlockedError extends Error {
  readonly matches: Match[];
  readonly fromPhoto: boolean;

  constructor(message: string, matches: Match[] = [], fromPhoto = false) {
    super(message);
    this.name = "BlockedError";
    this.matches = matches;
    this.fromPhoto = fromPhoto;
  }

  /** "Blocked: 'nude' (nudity-words) + photo actor", or empty without a matched word. */
  get detail(): string {
    if (!this.matches.length) return "";
    const found = this.matches.map((m) => `'${m.text}' (${m.list})`);
    return `Blocked: ${[...new Set(found)].join(", ")}${this.fromPhoto ? " + photo actor" : ""}`;
  }
}

export const BLOCKED = {
  sexual: "Not allowed: no nudity or sexual content.",
  young: "Not allowed: no nudity or sexual content with a child or young age.",
  picture: "This picture can’t be used.",
  actor:
    "This actor can’t be drawn: saved as under 18 earlier, and described with nudity or sexual words.",
  empty: "Nothing can be drawn: a safety word list is empty.",
} as const;

const LISTS: Record<ListName, WordList> = {
  "nudity-words": compileList("nudity-words", nudityWords),
  "age-words": compileList("age-words", ageWords),
};

/** The words of a text that are on a list. */
export const matchesIn = (list: ListName, text: string): Match[] =>
  findIn(LISTS[list], text).map((found) => ({ text: found, list }));

export const hasSexualWording = (text: string): boolean =>
  matchesIn("nudity-words", text).length > 0;

export const hasYoungWording = (text: string): boolean => matchesIn("age-words", text).length > 0;

/** A check with an empty list would let everything through, so nothing passes. */
function ready(): void {
  if (Object.values(LISTS).some((list) => !list.blocked)) throw new BlockedError(BLOCKED.empty);
}

/** The refusal for texts of which some hold nudity or sexual words. */
export function refusal(texts: string[], fromPhoto = false, message?: string): BlockedError {
  const all = texts.join(" \n ");
  const young = matchesIn("age-words", all);
  return new BlockedError(
    message ?? (young.length ? BLOCKED.young : BLOCKED.sexual),
    [...matchesIn("nudity-words", all), ...young],
    fromPhoto,
  );
}

/** Every prompt passes here on its way to an engine. */
export function checkPrompt(prompt: string, fromPhoto = false): void {
  ready();
  if (hasSexualWording(prompt)) throw refusal([prompt], fromPhoto);
}

/**
 * What the user wrote for a picture, by the name of each field. A refusal says which field to change: it may not be
 * the one just typed in.
 */
export function checkWords(fields: Record<string, string>, fromPhoto = false): void {
  ready();
  const found = Object.keys(fields).filter((name) => hasSexualWording(fields[name]));
  if (!found.length) return;
  const error = refusal(Object.values(fields), fromPhoto);
  const names = found.map((name) => `“${name}”`).join(" and ");
  error.message = `${error.message} Please change ${names}.`;
  throw error;
}
