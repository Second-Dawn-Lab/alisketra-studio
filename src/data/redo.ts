// "Redo" with "What should change?": a small fix is a quick edit of the picture, a bigger change (another pose or
// angle) draws it again with the instruction added. The app picks; the user can switch.

export type RedoMode = "edit" | "redraw";

export const REDO_MODES = [
  {
    value: "edit",
    label: "Quick edit",
    description: "Changes this picture and keeps the rest as it is.",
  },
  {
    value: "redraw",
    label: "Redraw",
    description: "Draws the picture again, with your instruction added.",
  },
] as const;

/** Words that ask for another picture, not a fix to this one: the pose, the angle, the framing, the whole. */
const BIGGER = [
  /\b(pose|posture|angle|view|viewpoint|camera|perspective|composition|layout|framing)\b/,
  /\b(zoom|closer|farther|further away|full[- ]body|whole body|close[- ]up)\b/,
  /\b(turn(s|ed|ing)?|rotat(e|ed|ing)|facing|profile|three[- ]quarter)\b/,
  /\bfrom (the )?(back|side|front|behind|above|below)\b/,
  /\b(sit(s|ting)?|stand(s|ing)?|walk(s|ing)?|run(s|ning)?|jump(s|ing)?|kneel(s|ing)?|lying|lie down|crouch(es|ing)?|wav(e|es|ing)|danc(e|es|ing))\b/,
  /\barms? (crossed|folded|raised|up|down)\b/,
  /\b(redraw|start (again|over)|from scratch|another (one|scene|place)|different (scene|place|room))\b/,
];

/** Words that ask for something to be taken away. A quick edit tends to leave it; a redraw does it. */
const REMOVAL =
  /\b(no|remove[sd]?|removing|without|delete[sd]?|erase[sd]?|take (off|away|out)|get rid of|lose the)\b/;

export const isRemoval = (instruction: string): boolean =>
  REMOVAL.test(instruction.trim().toLowerCase());

/** The way to follow an instruction that suits it. Without one there is nothing to edit: the picture is drawn again. */
export function suggestRedoMode(instruction: string): RedoMode {
  const text = instruction.trim().toLowerCase();
  return !text || isRemoval(text) || BIGGER.some((words) => words.test(text)) ? "redraw" : "edit";
}

/** Words of an instruction that name nothing that could be taken away. */
const FILLER = new Set(
  "no not remove removed removes removing without delete erase take off away out get rid lose the and any his her their him them this that please more all with from".split(
    " ",
  ),
);

/** "glasses" and "glass", "beards" and "beard" count as the same word. */
const stem = (word: string) => word.replace(/(es|s)$/, "");

/**
 * An actor's must-have features without those an instruction takes away, so that "no glasses" is not answered with
 * "always with round glasses".
 */
export function featuresWithout(features: string, instruction: string): string {
  if (!isRemoval(instruction)) return features;
  const named = (instruction.toLowerCase().match(/[a-z]+/g) ?? [])
    .filter((word) => word.length > 2 && !FILLER.has(word))
    .map(stem);
  return features
    .split(/\s*(?:,|;|\band\b)\s*/)
    .filter((feature) => {
      const words = (feature.toLowerCase().match(/[a-z]+/g) ?? []).map(stem);
      return feature.trim() !== "" && !words.some((word) => named.includes(word));
    })
    .join(", ");
}

/** How a picture came from another one. Stored with the candidate. */
export interface Lineage {
  /** The candidate it was redone from. */
  from?: string;
  mode?: RedoMode;
  instruction?: string;
  /** A new version the user has not decided about yet. */
  fresh?: boolean;
  /** The close-up an expression was edited from. */
  source?: string;
  /** The outfit words the picture was drawn with. */
  outfit?: string;
  /** The user said that these are the words for what this picture shows. */
  outfitSet?: boolean;
}

export function lineage(picture: { context: string }): Lineage {
  if (!picture.context) return {};
  try {
    const value: unknown = JSON.parse(picture.context);
    return value && typeof value === "object" ? (value as Lineage) : {};
  } catch {
    return {};
  }
}

/** "Quick edit: add round glasses" */
export function lineageLabel({ mode, instruction }: Lineage): string {
  if (!mode) return "";
  const name = REDO_MODES.find((m) => m.value === mode)!.label;
  return instruction ? `${name}: ${instruction}` : name;
}

/** The pictures in order of drawing, but each new version right after the picture it was made from. */
export function inVersionOrder<T extends { candidateId: string; context: string }>(
  pictures: T[],
): T[] {
  const ids = new Set(pictures.map((p) => p.candidateId));
  const after = new Map<string, T[]>();
  const roots: T[] = [];
  for (const picture of pictures) {
    const { from } = lineage(picture);
    if (from && ids.has(from)) after.set(from, [...(after.get(from) ?? []), picture]);
    else roots.push(picture);
  }
  const out: T[] = [];
  const add = (picture: T) => {
    out.push(picture);
    after.get(picture.candidateId)?.forEach(add);
  };
  roots.forEach(add);
  return out;
}
