// The casting photoshoot an actor goes through: candidates, one of them the master picture, a sheet of views and
// expressions, a consistency test, approval. These are the slots its pictures fill.

import { showsOldOutfit } from "./outfit.ts";
import type { Candidate } from "./repo/images.ts";

export const CANDIDATE_SLOT = "candidate";
export const REFERENCE_SLOT = "reference";
export const REFERENCE_LIMIT = 3;
/** A photo with its background taken away, made by the app for "Transform my photo". */
export const CUTOUT_SLOT = "cutout";
/** Pictures that show the photographed person as they are. They stay in the library: no export, no cover. */
export const PRIVATE_SLOTS: readonly string[] = [REFERENCE_SLOT, CUTOUT_SLOT];

/** What each photo of "Transform my photo" shows. The front of the face is needed, the others help. */
export const PHOTO_ROLES = [
  { value: "front", label: "Front face (required)", words: "their face from the front" },
  { value: "side", label: "Side (optional)", words: "them from the side" },
  { value: "body", label: "Full body (optional)", words: "their whole body" },
] as const;
export type PhotoRole = (typeof PHOTO_ROLES)[number]["value"];

export const LIKENESS_LEVELS = [
  { value: "close", label: "Close" },
  { value: "stylised", label: "Stylised" },
] as const;
/** "Transform" makes this many versions to pick from. */
export const TRANSFORM_COUNT = 4;
export const CANDIDATE_COUNTS = [1, 2, 4, 5, 6];
export const DEFAULT_CANDIDATE_COUNT = 4;

export const CLOSEUP_SLOT = "closeup";

export interface Tile {
  slot: string;
  label: string;
  /** What the picture shows, in the words sent to the image model. */
  view: string;
}

/** The views, drawn from the master picture. */
export const VIEW_TILES: readonly Tile[] = [
  {
    slot: "angle:front",
    label: "Front",
    view: "full body, standing, seen directly from the front, arms relaxed at the sides, neutral expression",
  },
  {
    slot: "angle:three-quarter",
    label: "3/4 view",
    view: "full body, standing, body and head turned 45 degrees to a three-quarter view, neutral expression",
  },
  {
    slot: "angle:side",
    label: "Side",
    view: "full body, standing, exact side profile view facing left, neutral expression",
  },
  {
    slot: "angle:back",
    label: "Back",
    view: "full body, standing, seen from directly behind, showing the back of the head and the clothes, face not visible",
  },
  {
    slot: "closeup",
    label: "Close-up portrait",
    view: "close-up portrait, the head filling most of the picture, facing the viewer, calm neutral expression",
  },
  {
    slot: "fullbody",
    label: "Full body",
    view: "full body from head to shoes, relaxed natural standing pose with the weight on one leg, neutral expression",
  },
];

/** The expressions, made by editing the close-up portrait: `view` is the expression to change it to. */
export const EXPRESSION_TILES: readonly Tile[] = [
  { slot: "expr:neutral", label: "Neutral", view: "a calm neutral expression, mouth closed" },
  { slot: "expr:happy", label: "Happy", view: "a happy expression with a wide smile" },
  {
    slot: "expr:sad",
    label: "Sad",
    view: "a sad expression: mouth turned down, drooping eyebrows",
  },
  {
    slot: "expr:scared",
    label: "Scared",
    view: "a scared expression: wide eyes, raised eyebrows, a small open mouth",
  },
  {
    slot: "expr:angry",
    label: "Angry",
    view: "an angry expression: eyebrows drawn down and together, a tight frowning mouth",
  },
  {
    slot: "expr:surprised",
    label: "Surprised",
    view: "a surprised expression: raised eyebrows, wide eyes, a round open mouth",
  },
];

export const SHEET_TILES: readonly Tile[] = [...VIEW_TILES, ...EXPRESSION_TILES];

export const TEST_TILES: readonly Tile[] = [
  {
    slot: "test:1",
    label: "Sitting",
    view: "full body, sitting on a plain wooden stool, hands on the knees, facing the viewer",
  },
  {
    slot: "test:2",
    label: "Walking",
    view: "full body, walking towards the viewer, one foot forward, arms swinging",
  },
  {
    slot: "test:3",
    label: "Waving",
    view: "full body, standing, waving hello with one raised hand, smiling slightly",
  },
  {
    slot: "test:4",
    label: "Arms crossed",
    view: "full body, standing with arms crossed, head tilted a little, calm expression",
  },
];

export const findTile = (slot: string): Tile | undefined =>
  [...SHEET_TILES, ...TEST_TILES].find((t) => t.slot === slot);

export interface Readiness {
  master: Candidate | null;
  /** Sheet tiles that have a picture. */
  sheet: number;
  /** Test poses with a picture marked OK. */
  tests: number;
  /** What is still to do before the actor can be approved. */
  missing: string[];
}

/**
 * How far a photoshoot is, from the pictures of one version of an actor. With the outfit's words, sheet and test
 * pictures that show another outfit do not count.
 */
export function readiness(pictures: Candidate[], outfit?: string): Readiness {
  const chosen = new Map(pictures.filter((p) => p.chosen).map((p) => [p.slot, p]));
  const master = chosen.get(CANDIDATE_SLOT) ?? null;
  const old = (slot: string) => {
    const picture = chosen.get(slot);
    return !!picture && outfit !== undefined && showsOldOutfit(picture, pictures, outfit);
  };
  const counts = (slot: string) => chosen.has(slot) && !old(slot);
  const sheet = SHEET_TILES.filter((t) => counts(t.slot)).length;
  const tests = TEST_TILES.filter(
    (t) => counts(t.slot) && chosen.get(t.slot)!.mark === "ok",
  ).length;
  const outdated = [...SHEET_TILES, ...TEST_TILES].filter((t) => old(t.slot)).length;
  const missing: string[] = [];
  if (!master) missing.push("Pick a master picture.");
  if (outdated) missing.push(`Redraw the pictures that show the old outfit: ${outdated}.`);
  if (sheet < SHEET_TILES.length) {
    missing.push(`Fill the sheet: ${sheet} of ${SHEET_TILES.length} pictures.`);
  }
  if (tests < TEST_TILES.length) {
    missing.push(`Mark the consistency test OK: ${tests} of ${TEST_TILES.length} poses.`);
  }
  return { master, sheet, tests, missing };
}
