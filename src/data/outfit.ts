// The master picture says what the actor wears; the outfit's words must follow it. Every picture the app draws notes
// the words it was drawn with, so that the ones showing another outfit can be told apart.

import { lineage } from "./redo.ts";

/** What of a picture is needed to tell its outfit. */
export interface Worn {
  candidateId: string;
  path: string;
  prompt: string;
  context: string;
}

/** The outfit words in the prompts of pictures drawn before they were noted. */
const SAID =
  /\bWearing (.+?)(?:, exactly as in Picture 1| instead of the clothes in Picture 1|, not the clothes of the photo)?\.(?= (?:Dressed exactly|Fully clothed|The whole background)|\s*$)/;

/**
 * The outfit words a picture was drawn with. A change to a picture without its own note shows what that picture
 * showed. `null` where nobody knows, as with an upload.
 */
export function outfitOf(picture: Worn, all: Worn[], seen = new Set<string>()): string | null {
  const made = lineage(picture);
  if (made.outfit !== undefined) return made.outfit;
  const said = SAID.exec(picture.prompt);
  if (said) return said[1];
  seen.add(picture.candidateId);
  const from = all.find(
    (p) => !seen.has(p.candidateId) && (p.path === made.source || p.candidateId === made.from),
  );
  return from ? outfitOf(from, all, seen) : null;
}

const plain = (words: string) =>
  words
    .trim()
    .replace(/[\s.,;]+$/, "")
    .toLowerCase();

export const sameOutfit = (a: string, b: string): boolean => plain(a) === plain(b);

/** Whether a picture is known to show another outfit than the one of these words. */
export function showsOldOutfit(picture: Worn, all: Worn[], words: string): boolean {
  const worn = outfitOf(picture, all);
  return worn !== null && !sameOutfit(worn, words);
}

/** Words that ask for a change of clothes without being part of them. */
const ASKING = [
  /^(?:please|now|then|and|also|can you|could you)\s+/i,
  /^(?:change|switch|swap|replace)(?:\s+(?:her|his|their|the))?(?:\s+(?:outfit|clothes|clothing|costume|dress))?(?:\s+(?:to|into|with|for))?\s+/i,
  /^(?:put|dress(?:ed)?)(?:\s+(?:her|him|them))?(?:\s+(?:on|up|in(?:to)?|as))?\s+/i,
  /^(?:make|let|give)\s+(?:it|her|him|them)(?:\s+(?:wear(?:ing)?|into|to be|be))?\s+/i,
  /^(?:wear(?:s|ing)?|outfit:)\s+/i,
];

/** "put summer mini dress" → "summer mini dress": what an instruction says is to be worn. */
export function outfitFromInstruction(instruction: string): string {
  let words = instruction.trim();
  for (let before = ""; before !== words;) {
    before = words;
    for (const asking of ASKING) words = words.replace(asking, "");
  }
  words = words.replace(/(?:\s+(?:on|instead|please))?[\s.,;!]*$/i, "").trim();
  return words || instruction.trim();
}
