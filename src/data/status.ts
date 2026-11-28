// Episode progress: what the cards, tabs and project status lines show.

import type { EpisodeOverview, EpisodeStatus } from "./types.ts";

type Content = Pick<EpisodeOverview, "status" | "hasStory" | "scriptLineScenes" | "shotCount">;

/** The status that follows from an episode's content. "done" is set by the user and stays until they reopen it. */
export function deriveStatus(e: Content): EpisodeStatus {
  if (e.status === "done") return "done";
  if (e.shotCount > 0) return "storyboard";
  if (e.scriptLineScenes > 0) return "script";
  if (e.hasStory) return "story";
  return "outline";
}

export function statusLabel(e: Pick<EpisodeOverview, "status" | "summary">): string {
  switch (e.status) {
    case "done":
      return "Done";
    case "storyboard":
      return "Storyboard";
    case "script":
      return "Script";
    case "story":
      return "Story";
    case "outline":
      return e.summary.trim() ? "Outline ready" : "Outline";
  }
}

/** 0–100, for the bar on an episode card. */
export function progressPercent(
  e: Pick<EpisodeOverview, "status" | "summary" | "shotCount" | "readyShots">,
): number {
  switch (e.status) {
    case "done":
      return 100;
    case "storyboard":
      return Math.round(50 + (e.shotCount ? (e.readyShots / e.shotCount) * 40 : 0));
    case "script":
      return 40;
    case "story":
      return 25;
    case "outline":
      return e.summary.trim() ? 12 : 4;
  }
}

export type EpisodeTab = "story" | "script" | "storyboard" | "voice" | "preview";
export const EPISODE_TABS: { id: EpisodeTab; label: string }[] = [
  { id: "story", label: "Story" },
  { id: "script", label: "Script" },
  { id: "storyboard", label: "Storyboard" },
  { id: "voice", label: "Voice" },
  { id: "preview", label: "Preview" },
];

/** Whether a tab gets a ✓. Voice and Preview cannot be done yet. */
export function tabDone(tab: EpisodeTab, e: EpisodeOverview): boolean {
  switch (tab) {
    case "story":
      return e.hasStory || e.status === "done";
    case "script":
      return e.scriptLineScenes > 0 || e.status === "done";
    case "storyboard":
      return (e.shotCount > 0 && e.readyShots === e.shotCount) || e.status === "done";
    default:
      return false;
  }
}

/** The episode to work on next: the one that is furthest along without being done, else the first unfinished one. */
export function currentEpisode<T extends EpisodeOverview>(episodes: T[]): T | undefined {
  const open = episodes.filter((e) => e.status !== "done");
  const rank: Record<EpisodeStatus, number> = {
    outline: 0,
    story: 1,
    script: 2,
    storyboard: 3,
    done: 4,
  };
  return open.reduce<T | undefined>(
    (best, e) => (!best || rank[e.status] > rank[best.status] ? e : best),
    undefined,
  );
}

/** One line for a project card, e.g. "Episode 3 in storyboard". */
export function projectStatusLine(episodes: EpisodeOverview[], single: boolean): string {
  if (episodes.length === 0) return "No episodes yet";
  const current = currentEpisode(episodes);
  if (!current) return single ? "Done" : "All episodes done";
  if (current.status === "outline") {
    const done = episodes.length - episodes.filter((e) => e.status !== "done").length;
    if (done === 0) return single ? "Ready to write" : "Ready to start episode 1";
    return `${done} / ${episodes.length} episodes done`;
  }
  const stage = statusLabel(current).toLowerCase();
  return single ? `In ${stage}` : `Episode ${episodes.indexOf(current) + 1} in ${stage}`;
}
