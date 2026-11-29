// The styles that come with the app. They are read-only; "Use this style" makes an editable copy. Their preview
// boards are the pictures in src/assets/styles/, named like the preset.

export interface PresetStyle {
  /** "preset:doodle" */
  id: string;
  /** The name of the board's file. */
  board: string;
  name: string;
  description: string;
  prompt: string;
  mood: string;
  palette: string;
}

const preset = (board: string, style: Omit<PresetStyle, "id" | "board">): PresetStyle => ({
  id: `preset:${board}`,
  board,
  ...style,
});

export const PRESET_STYLES: readonly PresetStyle[] = [
  preset("doodle", {
    name: "Doodle",
    description:
      "A warm, friendly cartoon: bold dark outlines, flat colours and cosy evening light. Faces are simple, with dot eyes, a small smile and rosy cheeks.",
    prompt:
      "Friendly 2D doodle cartoon illustration: bold clean dark outlines, flat colours with very light soft shading, simple rounded shapes, tidy detail, characters with simple faces (small solid oval eyes, tiny nose, little curved mouth, soft rosy cheeks)",
    mood: "Cosy, warm, cheerful",
    palette: "Peach and lavender evening sky, terracotta, olive green, warm lamp yellow",
  }),
  preset("storybook", {
    name: "Storybook",
    description:
      "Soft watercolour picture-book art on textured paper: gentle edges, calm warm light and sweet simple faces.",
    prompt:
      "Hand-painted watercolour picture-book illustration on textured paper: soft translucent washes, gentle fine pencil edges, visible paper grain, simple sweet faces with small dark eyes and rosy cheeks",
    mood: "Gentle, quiet, nostalgic",
    palette: "Dusty violet and rose dusk, sage green, brick red, honey lamp light",
  }),
  preset("anime-cinematic", {
    name: "Anime Cinematic",
    description:
      "Detailed film-like anime: crisp linework, rich saturated colours, glowing sunsets and dramatic light. Characters have large expressive eyes and flowing hair.",
    prompt:
      "Cinematic anime film still: crisp fine linework, cel shading with rich gradients, large expressive detailed eyes, very high detail, dramatic rim light, soft lens glow and reflections",
    mood: "Epic, emotional, luminous",
    palette: "Deep blue and orange golden hour, saturated greens, magenta clouds",
  }),
  preset("hand-painted-fantasy", {
    name: "Hand-painted Fantasy",
    description:
      "Bright painted animation with lush greenery, flowers and soft daylight. Characters have clean lines, warm eyes and soft shading.",
    prompt:
      "Hand-painted fantasy animation art: textured gouache and watercolour brushwork, soft sunlit daylight, clean simple linework, large warm eyes and soft shading, lush and richly detailed",
    mood: "Peaceful, wondrous, sunlit",
    palette: "Fresh leaf greens, sky blue, cream stone, terracotta, rose pink",
  }),
  preset("3d-cartoon", {
    name: "3D Cartoon",
    description:
      "A rounded 3D animated-film look: soft light, smooth materials and expressive big-eyed characters.",
    prompt:
      "Stylised 3D animated film render: smooth rounded forms, soft global illumination, gentle subsurface skin, large glossy expressive eyes, fine detail, shallow depth of field, rich warm materials",
    mood: "Warm, charming, cinematic",
    palette: "Golden sunset orange, soft purple sky, olive and forest green, red accents",
  }),
  preset("realistic", {
    name: "Realistic",
    description:
      "A photographic, cinematic look for documentaries and live action: warm lamplight against dusk shadows, true textures and a soft, shallow focus.",
    prompt:
      "Photorealistic cinematic photograph, like a still from a live-action film: natural skin and fabric textures, soft warm practical light against cool shadows, shallow depth of field, rich muted colours, fine film grain",
    mood: "Quiet, intimate, cinematic",
    palette: "Deep dusk blue, warm lamp amber, stone grey, muted green",
  }),
  preset("noir-comic", {
    name: "Noir Comic",
    description:
      "An inked black-and-white comic: heavy shadows, halftone dots, rain and a single deep red accent.",
    prompt:
      "Noir comic book art: heavy black ink, crisp linework, halftone dot shading and cross-hatching, high-contrast shadows, black, white and warm grey with a single deep red accent colour",
    mood: "Moody, mysterious, tense",
    palette: "Black, white, warm greys, one deep red accent",
  }),
];

export const findPreset = (id: string): PresetStyle | undefined =>
  PRESET_STYLES.find((p) => p.id === id);
