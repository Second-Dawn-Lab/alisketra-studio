// Which screen is showing. Everything below "settings" belongs to an open project.

import type { AiScreen } from "../data/ai/context.ts";
import type { EpisodeTab } from "../data/status.ts";
import type { EpisodeOverview } from "../data/types.ts";

export type ProjectRoute =
  | { screen: "season" }
  | { screen: "season-story" }
  | { screen: "episode"; episodeId: string; tab: EpisodeTab; shotId?: string }
  | { screen: "cast" }
  | { screen: "places" }
  | { screen: "bible" };

export type Route =
  { screen: "home" } | { screen: "wizard" } | { screen: "settings" } | ProjectRoute;

export const isProjectRoute = (route: Route): route is ProjectRoute =>
  route.screen !== "home" && route.screen !== "wizard" && route.screen !== "settings";

export const aiScreenOf = (route: ProjectRoute): AiScreen => route;

/** Opens an episode where its work is. */
export function episodeRoute(episode: EpisodeOverview, tab?: EpisodeTab): ProjectRoute {
  const furthest: EpisodeTab =
    episode.shotCount > 0 ? "storyboard" : episode.scriptLineScenes > 0 ? "script" : "story";
  return { screen: "episode", episodeId: episode.id, tab: tab ?? furthest };
}
