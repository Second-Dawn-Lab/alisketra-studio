// The words sent to the image model. Ported from the spike (scripts/make_character.py), with the drawing style taken
// from the style library and the actor from its identity, instead of being written into each prompt.

import { figure, grownUp, outfitWords, type Identity, type Outfit } from "./identity.ts";
import type { StyleFields } from "./repo/styles.ts";
import type { PhotoRole } from "./photoshoot.ts";
import { PHOTO_ROLES } from "./photoshoot.ts";
import type { Likeness, ReferenceMode } from "./types.ts";

export const ACTOR_SIZE = { width: 928, height: 1152 };
export const BOARD_SIZE = { width: 1536, height: 1024 };
export const SCENE_SIZE = { width: 1344, height: 768 };

const sentence = (text: string) => {
  const trimmed = text.trim().replace(/[\s.,;]+$/, "");
  return trimmed ? `${trimmed}.` : "";
};

const join = (...parts: (string | false)[]) => parts.filter(Boolean).join(" ");

/** A style in one run of text. */
export function styleText(style: Pick<StyleFields, "prompt" | "mood" | "palette">): string {
  return join(
    sentence(style.prompt),
    !!style.mood.trim() && sentence(`Mood: ${style.mood}`),
    !!style.palette.trim() && sentence(`Colours: ${style.palette}`),
  );
}

const drawingStyle = (style: Pick<StyleFields, "prompt" | "mood" | "palette">) =>
  `Drawing style: ${styleText(style)}`;

/**
 * How a person looks in a style. Its mood and colours describe scenes: sent with an actor they paint skies into the
 * studio backdrop. "Visual style" suits a photographic look as well as a drawn one.
 */
const personStyle = (style: Pick<StyleFields, "prompt">) =>
  `Visual style: ${sentence(style.prompt.replace(HAIR_WORDS, ""))}`;

/**
 * Two built-in styles once spoke of hair, which put hair on bald heads. Actors saved with those words still have them.
 */
const HAIR_WORDS = /,\s*(?:detailed|flowing) hair\b/g;

type Look = Pick<StyleFields, "prompt"> | null;

/**
 * The words that name a look, without the details it goes on to list: in a change to a picture, "detailed hair" gives
 * a bald head hair.
 */
export function lookName(prompt: string): string {
  const head = prompt.split(/[:.;(\n]/)[0].trim();
  return head.split(/\s+/).length > 14 ? head.split(",")[0].trim() : head;
}

/** For a change to a picture: without these words the model drifts to a look of its own. */
const keepStyle = (style: Look) =>
  !!style?.prompt.trim() &&
  `Keep the visual style exactly as it is in the picture, for the face and the whole body: ${sentence(lookName(style!.prompt))}`;

/**
 * The photoshoot's backdrop: nothing that could become part of the actor. Said as what is there; naming what should
 * not be there tends to draw it.
 */
const STUDIO =
  "The whole background is one solid, flat, very light grey colour, the same from edge to edge. Only one character. No text, no lettering, no border.";

/**
 * The actor's must-have features, said first and said again at the end. The image model takes no numeric weights, so
 * the extra weight is in the place and the repeating.
 */
const mustHave = (identity: Pick<Identity, "features">) => {
  const features = identity.features.trim().replace(/[\s.;]+$/, "");
  return {
    first: features ? `Important: always with ${features}.` : "",
    last: features
      ? `Do not leave out or change any of these, they must be clearly visible: ${features}.`
      : "",
  };
};

const FULL_BODY =
  "Full body from head to shoes, standing and facing the viewer, centred, calm neutral face.";

/** Whatever the outfit is, a swimsuit included: it is worn, and nothing is added to it or left off. */
const CLOTHED = "Dressed exactly as said.";

/** "Picture 1", "Pictures 1 and 2", "Pictures 1, 2 and 3" */
const pictures = (count: number) => {
  const numbers = Array.from({ length: count }, (_, i) => i + 1);
  return count === 1 ? "Picture 1" : `Pictures ${numbers.slice(0, -1).join(", ")} and ${count}`;
};

// --- Actors -------------------------------------------------------------------

const FACES = [
  "a slightly rounder face",
  "a slightly longer, narrower face",
  "a wider jaw",
  "softer features",
  "sharper features",
  "a squarer chin",
];
const HAIR = [
  "hair a little shorter",
  "hair a little longer",
  "hair slightly messier",
  "hair neatly parted",
  "hair with more volume",
  "hair swept to one side",
];
const BUILDS = [
  "slightly narrower shoulders",
  "slightly broader shoulders",
  "a relaxed posture",
  "an upright posture",
  "slightly longer legs",
];

/**
 * Small differences between the candidates of one round, so that they are not copies of each other. Within a round
 * no detail repeats. The user's own description stays in charge.
 */
export function variation(index: number, offset: number, face: string): string {
  const pick = (list: string[], step: number) => list[(offset + index * step) % list.length];
  const bald = /\b(bald|shaved head|no hair)\b/i.test(face);
  return [pick(FACES, 1), bald ? "" : pick(HAIR, 1), pick(BUILDS, 1)].filter(Boolean).join(", ");
}

/** An actor as a photoshoot draws them: who they are, and what they wear for it. */
export type Dressed = Identity & { outfit: Outfit; outfitText: string };

const wearing = (identity: Dressed, instead: string) =>
  `Wearing ${outfitWords(identity)}${instead}. ${CLOTHED}`;

/**
 * Whatever a person has or lacks on their face, said without naming it: the image model draws what is named, whether
 * the person has it or not.
 */
const FACE_AS_PHOTOGRAPHED =
  "Their head and face are exactly as in the photo, with as much or as little hair as there, nothing added and nothing taken away.";

export interface CandidateOptions {
  style: Pick<StyleFields, "prompt" | "mood" | "palette">;
  identity: Dressed;
  variation: string;
  /** Reference photos, used in this way; `null` without any. */
  references: { mode: Exclude<ReferenceMode, "transform">; count: number } | null;
}

export function actorCandidatePrompt(options: CandidateOptions): string {
  const { identity, references } = options;
  const who = figure(identity);
  const person = references && pictures(references.count);
  const likeness = references?.mode === "likeness";
  const subject = !references
    ? `A full-body casting picture of one original character: ${who}.`
    : likeness
      ? `A full-body casting picture of the exact person shown in ${person}: ${who}. Show that very person, with the same face shape, eyes, eyebrows, nose, mouth, skin tone, hair colour and hairstyle as in ${person}. ${FACE_AS_PHOTOGRAPHED} Anyone who knows them must recognise them at once.`
      : `A full-body casting picture of one new, original character: ${who}. Take only a loose inspiration from the person in ${person}, with a different face of their own.`;
  const must = mustHave(identity);
  const face = sentence(identity.face);
  return join(
    subject,
    grownUp(identity),
    must.first,
    FULL_BODY,
    personStyle(options.style),
    wearing(identity, references ? ", not the clothes of the photo" : ""),
    STUDIO,
    // With a likeness to keep, the photo is in charge of the face, and nothing is varied.
    !!face && (likeness ? `Where the photo does not show it: ${face}` : `Face and body: ${face}`),
    !likeness &&
      !!options.variation &&
      `Where the description leaves it open: ${sentence(options.variation)}`,
    likeness && `The face is the face of the person in ${person}.`,
    must.last,
  );
}

export interface TransformOptions {
  style: Pick<StyleFields, "prompt">;
  identity: Dressed;
  likeness: Likeness;
  /** What each of the pictures given shows, in their order. */
  photos: PhotoRole[];
}

const HOW_ALIKE: Record<Likeness, string> = {
  close:
    "In the face, the likeness comes before the style: a detailed portrait of this very person, with the real shape and colour of the eyes, eyelids, brows, nose, lips, jaw and ears, their skin tone and skin marks and their hairline, all with true-to-life proportions. Anyone who knows them must recognise them at once. The visual style changes only lines, colours, shading and texture.",
  stylised:
    "Turn them into a lively caricature in the visual style: clearly exaggerate what is most distinctive about the shape of their head, nose, chin, mouth and brows, and simplify everything else into bold shapes. A friend still recognises them.",
};

/** "Transform my photo": the photographed person as the actor. */
export function transformPrompt(options: TransformOptions): string {
  const { identity, photos } = options;
  const person = pictures(photos.length);
  const shows = photos.map(
    (role, i) => `Picture ${i + 1} shows ${PHOTO_ROLES.find((r) => r.value === role)!.words}`,
  );
  const must = mustHave(identity);
  const known = sentence(identity.face);
  return join(
    `Turn the person in ${person} into a full-body casting picture of that same person: ${figure(identity)}.`,
    sentence(shows.join(". ")),
    HOW_ALIKE[options.likeness],
    FACE_AS_PHOTOGRAPHED,
    grownUp(identity),
    must.first,
    FULL_BODY,
    photos.includes("body")
      ? "Take the build and proportions of the body from the full-body picture."
      : "Draw the whole body to match the build and height described.",
    personStyle(options.style),
    wearing(identity, ", not the clothes of the photo"),
    STUDIO,
    !!known && `Also true of them: ${known}`,
    must.last,
  );
}

/** A photo's background taken away, before "Transform". */
export const cutoutPrompt = (): string =>
  "Replace the whole background of this photo with one plain, flat, very light grey colour. Keep the person exactly as they are in the photo: the same face, hair, skin, expression, everything they wear, pose, size and position. Add nothing to them. Nothing but this one person remains.";

/**
 * One view of the sheet or one test pose, drawn from the master picture (and, for the test, the close-up).
 * `dressed`: whether the master picture already wears the chosen outfit.
 */
export function actorViewPrompt(
  identity: Dressed,
  view: string,
  references = 1,
  dressed = true,
): string {
  const must = mustHave(identity);
  return join(
    `The exact same character as in ${pictures(references)} (${figure(identity)}): ${sentence(view)}`,
    must.first,
    "Keep face shape, facial features, hair, body build, colours and drawing style identical to Picture 1.",
    wearing(
      identity,
      dressed ? ", exactly as in Picture 1" : " instead of the clothes in Picture 1",
    ),
    STUDIO,
    must.last,
  );
}

/**
 * An expression tile: the close-up portrait with another expression. Nothing is named that the actor may not have:
 * the image model draws what is named.
 */
export function expressionPrompt(
  identity: Pick<Identity, "features">,
  expression: string,
  style: Look,
): string {
  return join(
    `Change only the facial expression, to ${sentence(expression)}`,
    "Keep everything else exactly as it is: the same person, face shape, hair, clothes, framing and background. Add nothing to the face or the head and take nothing away.",
    keepStyle(style),
    mustHave(identity).last,
  );
}

/** A quick edit: the picture with one thing changed. */
export function editPrompt(
  instruction: string,
  identity: Pick<Identity, "features"> | null,
  style: Look,
): string {
  const features = identity?.features.trim();
  return join(
    sentence(instruction),
    "Change only what this asks for. Keep everything else exactly as it is: the same people and things, faces, bodies, pose, framing and background.",
    keepStyle(style),
    // The instruction itself may be about one of the features, so it comes first and wins.
    !!features && `Unless the instruction says otherwise, keep: ${sentence(features!)}`,
  );
}

/** A redraw: the picture's own prompt with what the user asks for added. */
export const withInstruction = (prompt: string, instruction: string): string =>
  join(
    !!instruction.trim() && `Most important: ${sentence(instruction)}`,
    prompt,
    !!instruction.trim() && `Be sure of this: ${sentence(instruction)}`,
  );

/** How a character looks in a project: the actor in the character's wardrobe, redrawn in the project's style. */
export function costumePrompt(
  identity: Identity,
  wardrobe: string,
  restyle: Pick<StyleFields, "prompt" | "mood" | "palette"> | null,
): string {
  const keep = restyle
    ? `Redraw the character in Picture 1 (${figure(identity)}) in a different visual style, as recognisably the same person: the same face shape, facial features, hairstyle and hair colour, skin tone, build and age.`
    : `The exact same character as in Picture 1 (${figure(identity)}), in other clothes. Keep face shape, facial features, hair, skin, build and drawing style identical to Picture 1.`;
  const must = mustHave(identity);
  return join(
    keep,
    must.first,
    !!restyle && personStyle(restyle),
    `Replace the clothes with: ${sentence(wardrobe)}`,
    CLOTHED,
    FULL_BODY,
    STUDIO,
    must.last,
  );
}

// --- Styles -------------------------------------------------------------------

/** Style references are only samples: their people, places and layouts must not come back. */
const samples = (count: number) =>
  count > 0 &&
  `${count === 1 ? "The picture given is only a sample" : "The pictures given are only samples"} of the drawing style: take the brushwork, line, colours and texture, and draw none of the people, things, places or layouts shown there.`;

/**
 * The style board: four sample scenes in one picture. They are other scenes than references are likely to show, so
 * that the board shows whether the style carries over.
 */
export function styleBoardPrompt(
  style: Pick<StyleFields, "prompt" | "mood" | "palette">,
  references = 0,
): string {
  return join(
    "A style sample sheet: a 2x2 grid of four separate pictures with thin white borders between them, all in exactly the same drawing style.",
    "Top left: a sandy beach with waves and a small boat.",
    "Top right: a kitchen with a stove, hanging pans and a wooden table.",
    "Bottom left: a close-up portrait of an old man with a flat cap.",
    "Bottom right: a narrow path through a dense forest.",
    drawingStyle(style),
    samples(references),
    "No text, no lettering.",
  );
}

/** A scene of the user's own, from words alone: exactly how a shot is drawn. */
export function styleScenePrompt(
  style: Pick<StyleFields, "prompt" | "mood" | "palette">,
  scene: string,
): string {
  return join(sentence(scene), drawingStyle(style), "No text, no lettering.");
}
