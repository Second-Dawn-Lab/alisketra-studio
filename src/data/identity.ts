// Who an actor is, as the user fills it in, and the words that make of it. Actors are adults. Clothes are no part of
// who they are: the photoshoot has an outfit of its own, so that no costume is baked into the face.

export const AGES = [
  { value: "young-adult", label: "Young adult (18–25)", short: "Young adult" },
  { value: "adult", label: "Adult", short: "Adult" },
  { value: "middle-aged", label: "Middle-aged", short: "Middle-aged" },
  { value: "senior", label: "Senior", short: "Senior" },
] as const;

export const GENDERS = [
  { value: "male", label: "Male" },
  { value: "female", label: "Female" },
  { value: "trans-man", label: "Trans man" },
  { value: "trans-woman", label: "Trans woman" },
  { value: "non-binary", label: "Non-binary" },
  { value: "unspecified", label: "Unspecified" },
] as const;

export const BODIES = [
  { value: "unspecified", label: "Unspecified" },
  { value: "slim", label: "Slim" },
  { value: "average", label: "Average" },
  { value: "athletic", label: "Athletic" },
  { value: "muscular", label: "Muscular" },
  { value: "curvy", label: "Curvy" },
  { value: "heavy", label: "Heavy" },
] as const;

export const HEIGHTS = [
  { value: "short", label: "Short" },
  { value: "average", label: "Average" },
  { value: "tall", label: "Tall" },
] as const;

export type Age = (typeof AGES)[number]["value"];
export type Gender = (typeof GENDERS)[number]["value"];
export type Body = (typeof BODIES)[number]["value"];
export type Height = (typeof HEIGHTS)[number]["value"];

export interface Identity {
  age: Age;
  gender: Gender;
  body: Body;
  height: Height;
  /** Face, hair, skin and build in the user's words. */
  face: string;
  /** What may never be missing ("round glasses, a white beard"): given extra weight in every picture. */
  features: string;
}

/** [male, female, either]. Every one says "adult". */
const NOUNS: Record<Age, [string, string, string]> = {
  "young-adult": ["young adult man", "young adult woman", "young adult"],
  adult: ["adult man", "adult woman", "adult person"],
  "middle-aged": ["middle-aged adult man", "middle-aged adult woman", "middle-aged adult"],
  senior: ["elderly adult man", "elderly adult woman", "elderly adult"],
};

/** "young adult woman", "elderly adult man", "non-binary adult person". */
export function noun({ age, gender }: Pick<Identity, "age" | "gender">): string {
  const [male, female, either] = NOUNS[age];
  if (gender === "male" || gender === "trans-man") return male;
  if (gender === "female" || gender === "trans-woman") return female;
  return gender === "non-binary" ? `non-binary ${either}` : either;
}

export const withArticle = (text: string) => `${/^[aeiou]/i.test(text) ? "an" : "a"} ${text}`;

/**
 * Said of every actor who is drawn in full: some looks (3D cartoon above all) otherwise give a young adult the body
 * of a child.
 */
export const grownUp = ({ age }: Pick<Identity, "age">): string =>
  `Clearly a grown adult${age === "young-adult" ? " of about 24" : ""}: a mature face, full adult body proportions, long legs and a head that is small next to the body.`;

/** "a young adult woman, slim build, tall" */
export function figure(identity: Identity): string {
  const parts = [withArticle(noun(identity))];
  if (identity.body !== "unspecified") parts.push(`${identity.body} build`);
  parts.push(identity.height === "average" ? "average height" : identity.height);
  return parts.join(", ");
}

// --- The photoshoot's outfit ----------------------------------------------------

export const OUTFITS = [
  { value: "grey", label: "Grey basics" },
  { value: "custom", label: "Custom" },
] as const;

export type Outfit = (typeof OUTFITS)[number]["value"];

export const GREY_BASICS = "a plain grey T-shirt, plain grey trousers and simple grey shoes";

/** What the actor wears in the photoshoot, in words. */
export const outfitWords = ({ outfit, outfitText }: { outfit: Outfit; outfitText: string }) =>
  (outfit === "custom" && outfitText.trim().replace(/[\s.,;]+$/, "")) || GREY_BASICS;

const label = <T extends string>(choices: readonly { value: T; label: string }[], value: T) =>
  choices.find((c) => c.value === value)?.label ?? value;

/** "Young adult · Female" */
export const ageGenderLabel = ({ age, gender }: Pick<Identity, "age" | "gender">): string =>
  [
    AGES.find((a) => a.value === age)?.short ?? age,
    gender === "unspecified" ? "" : label(GENDERS, gender),
  ]
    .filter(Boolean)
    .join(" · ");

/** A stored value that is one of the choices, else the fallback. */
export const oneOf = <T extends string>(
  choices: readonly { value: T }[],
  value: unknown,
  fallback: T,
): T => (choices.some((c) => c.value === value) ? (value as T) : fallback);
