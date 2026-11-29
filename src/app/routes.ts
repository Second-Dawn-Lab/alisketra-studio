// Which screen is showing. Project screens belong to an open project; the studio library (actors and styles) can be
// opened from home and from inside a project.

import type { AiScreen } from "../data/ai/context.ts";
import type { EpisodeTab } from "../data/status.ts";
import type { EpisodeOverview } from "../data/types.ts";

export type ProjectRoute =
  | { screen: "season" }
  | { screen: "season-story" }
  | { screen: "episode"; episodeId: string; tab: EpisodeTab; shotId?: string }
  | { screen: "cast" }
  | { screen: "places" }
  | { screen: "props" }
  | { screen: "sandbox" }
  | { screen: "bible" };

export type LibraryRoute =
  | { screen: "actors" }
  | { screen: "actor"; actorId: string }
  | { screen: "styles" }
  /** A style of the library, or a preset. */
  | { screen: "style"; styleId: string };

export type Route =
  { screen: "home" } | { screen: "wizard" } | { screen: "settings" } | ProjectRoute | LibraryRoute;

const LIBRARY_SCREENS = new Set<Route["screen"]>(["actors", "actor", "styles", "style"]);
const OUTSIDE = new Set<Route["screen"]>(["home", "wizard", "settings"]);

export const isLibraryRoute = (route: Route): route is LibraryRoute =>
  LIBRARY_SCREENS.has(route.screen);

export const isProjectRoute = (route: Route): route is ProjectRoute =>
  !OUTSIDE.has(route.screen) && !LIBRARY_SCREENS.has(route.screen);

export const aiScreenOf = (route: ProjectRoute | LibraryRoute): AiScreen => route;

/** Opens an episode where its work is. */
export function episodeRoute(episode: EpisodeOverview, tab?: EpisodeTab): ProjectRoute {
  const furthest: EpisodeTab =
    episode.shotCount > 0 ? "storyboard" : episode.scriptLineScenes > 0 ? "script" : "story";
  return { screen: "episode", episodeId: episode.id, tab: tab ?? furthest };
}
