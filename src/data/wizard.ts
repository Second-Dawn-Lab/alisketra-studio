// What the "New project" wizard asks, and what the answers add up to.

import type { Platform, ProjectKind } from "./types.ts";

export const KIND_LABELS: Record<ProjectKind, string> = {
  series: "Series",
  short: "Single short",
  reel: "Reel",
  documentary: "Documentary",
  movie: "Movie",
};

export const PLATFORM_LABELS: Record<Platform, string> = {
  youtube: "YouTube 16:9",
  reels: "Reels 9:16",
  tiktok: "TikTok 9:16",
};

export const aspectRatio = (platform: Platform): "16 / 9" | "9 / 16" =>
  platform === "youtube" ? "16 / 9" : "9 / 16";

export const EPISODE_CHOICES = [6, 8, 10, 12];
export const MINUTE_CHOICES = [1, 2, 5, 10];

const SHOTS_PER_MINUTE = 12;
const WORDS_PER_MINUTE = 130;

/** A single short or a reel has one episode and no season level. */
export const hasSeasons = (kind: ProjectKind): boolean => kind !== "short" && kind !== "reel";

export const targetShots = (minutes: number): number => Math.round(minutes * SHOTS_PER_MINUTE);
export const targetWords = (minutes: number): number => Math.round(minutes * WORDS_PER_MINUTE);

export const wordCount = (text: string): number => text.split(/\s+/).filter(Boolean).length;
/** Rough narration length in seconds; every shot holds for at least two. */
export const narrationSeconds = (lines: string[]): number =>
  Math.round(
    lines.reduce((sum, line) => sum + Math.max(2, (wordCount(line) / WORDS_PER_MINUTE) * 60), 0),
  );

export interface NewProjectInput {
  name: string;
  kind: ProjectKind;
  platform: Platform;
  episodes: number;
  minutes: number;
}

export function wizardSummary(
  input: Pick<NewProjectInput, "kind" | "platform" | "episodes" | "minutes">,
): string {
  const shots = targetShots(input.minutes);
  const words = targetWords(input.minutes);
  const frame = input.platform === "youtube" ? "16:9" : "9:16";
  if (!hasSeasons(input.kind)) {
    const what = input.kind === "reel" ? "reel" : "short";
    return `You get 1 ${what} with ~${shots} shots and ~${words} narration words, framed for ${frame}.`;
  }
  return `You get 1 season with ${input.episodes} episode cards, ~${shots} shots and ~${words} narration words per episode, framed for ${frame}.`;
}

/** The line under a project's name, e.g. "Season 1 · 10 episodes · 2 min". */
export function projectSubtitle(
  kind: ProjectKind,
  platform: Platform,
  episodes: number,
  minutes: number,
): string {
  if (!hasSeasons(kind))
    return `Single ${kind === "reel" ? "reel" : "short"} · ${minutes} min · ${PLATFORM_LABELS[platform]}`;
  return `Season 1 · ${episodes} ${episodes === 1 ? "episode" : "episodes"} · ${minutes} min`;
}
