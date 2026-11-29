// The bundled preview boards of the built-in styles.

import cartoon3d from "../assets/styles/3d-cartoon.png";
import anime from "../assets/styles/anime-cinematic.png";
import doodle from "../assets/styles/doodle.png";
import fantasy from "../assets/styles/hand-painted-fantasy.png";
import noir from "../assets/styles/noir-comic.png";
import realistic from "../assets/styles/realistic.png";
import storybook from "../assets/styles/storybook.png";
import { findPreset } from "../data/styles/presets.ts";

const BOARDS: Record<string, string> = {
  "3d-cartoon": cartoon3d,
  "anime-cinematic": anime,
  doodle,
  "hand-painted-fantasy": fantasy,
  "noir-comic": noir,
  realistic,
  storybook,
};

/** The picture of a preset's board, by the preset's id. */
export const presetBoard = (presetId: string): string | undefined => {
  const preset = findPreset(presetId);
  return preset && BOARDS[preset.board];
};
