// App settings (stored by the platform as JSON) and the recent projects list inside them.

import type { RecentProject } from "./database.ts";

export const THEME_CHOICES = [
  { value: "dark", label: "Dark" },
  { value: "light", label: "Light" },
  { value: "system", label: "Auto" },
] as const;

// "Who writes?" and "Who draws?" are saved but not connected to anything yet.
export const WRITER_CHOICES = [
  { value: "local", label: "Local model", description: "Runs on this computer." },
  {
    value: "claude",
    label: "Claude Code (MCP)",
    description: "Claude Code works on your project through MCP.",
  },
  { value: "codex", label: "Codex (ACP)", description: "Codex works on your project through ACP." },
  { value: "api", label: "API key", description: "A cloud model with your own key." },
  {
    value: "manual",
    label: "Copy-paste template",
    description: "Copy a prompt into any chat and paste the answer back.",
  },
] as const;

export const ARTIST_CHOICES = [
  { value: "comfy", label: "ComfyUI on this computer", description: "Generates images locally." },
  {
    value: "cloud",
    label: "Cloud image API",
    description: "Generates images with an online service.",
  },
  { value: "upload", label: "I upload my own images", description: "No image generator." },
] as const;

export type ThemeChoice = (typeof THEME_CHOICES)[number]["value"];
export type WriterChoice = (typeof WRITER_CHOICES)[number]["value"];
export type ArtistChoice = (typeof ARTIST_CHOICES)[number]["value"];

export interface AppSettings {
  theme: ThemeChoice;
  writer: WriterChoice;
  artist: ArtistChoice;
  showAdvanced: boolean;
  chatOpen: boolean;
  /** Where new and imported projects go. Empty: the default folder in Documents. */
  projectsDir: string;
  recentProjects: RecentProject[];
}

export const DEFAULT_SETTINGS: AppSettings = {
  theme: "dark",
  writer: "local",
  artist: "upload",
  showAdvanced: false,
  chatOpen: false,
  projectsDir: "",
  recentProjects: [],
};

const oneOf = <T extends string>(
  choices: readonly { value: T }[],
  value: unknown,
  fallback: T,
): T => (choices.some((c) => c.value === value) ? (value as T) : fallback);

/** Settings from a file that may be old, hand-edited or damaged: every field falls back to its default. */
export function sanitizeSettings(raw: unknown): AppSettings {
  const s = (raw && typeof raw === "object" ? raw : {}) as Partial<
    Record<keyof AppSettings, unknown>
  >;
  const d = DEFAULT_SETTINGS;
  return {
    theme: oneOf(THEME_CHOICES, s.theme, d.theme),
    writer: oneOf(WRITER_CHOICES, s.writer, d.writer),
    artist: oneOf(ARTIST_CHOICES, s.artist, d.artist),
    showAdvanced: s.showAdvanced === true,
    chatOpen: s.chatOpen === true,
    projectsDir: typeof s.projectsDir === "string" ? s.projectsDir : d.projectsDir,
    recentProjects: Array.isArray(s.recentProjects)
      ? (s.recentProjects as Partial<RecentProject>[])
          .filter((r) => typeof r?.path === "string" && r.path !== "")
          .map((r) => ({
            path: r.path!,
            name: String(r.name ?? ""),
            openedAt: String(r.openedAt ?? ""),
          }))
      : [],
  };
}

const MAX_RECENT = 30;
const samePath = (a: string, b: string) => a.replace(/[\\/]+$/, "") === b.replace(/[\\/]+$/, "");

/** The list with `path` at the top. */
export function addRecent(
  list: RecentProject[],
  path: string,
  name: string,
  now = new Date(),
): RecentProject[] {
  return [
    { path, name, openedAt: now.toISOString() },
    ...list.filter((r) => !samePath(r.path, path)),
  ].slice(0, MAX_RECENT);
}

export const removeRecent = (list: RecentProject[], path: string): RecentProject[] =>
  list.filter((r) => !samePath(r.path, path));
