// The data model. Plain types shared by the app, the tests and (later) an MCP server.

export const PROJECT_KINDS = ["series", "short", "reel", "documentary", "movie"] as const;
export type ProjectKind = (typeof PROJECT_KINDS)[number];

export const PLATFORMS = ["youtube", "reels", "tiktok"] as const;
export type Platform = (typeof PLATFORMS)[number];

export const EPISODE_STATUSES = ["outline", "story", "script", "storyboard", "done"] as const;
export type EpisodeStatus = (typeof EPISODE_STATUSES)[number];

export const SHOT_STATUSES = ["not_made", "ready", "needs_fix"] as const;
export type ShotStatus = (typeof SHOT_STATUSES)[number];

export const CAMERAS = [
  "wide",
  "medium",
  "close-up",
  "side",
  "back",
  "over-the-shoulder",
  "top-down",
] as const;

export interface Project {
  id: string;
  name: string;
  kind: ProjectKind;
  platform: Platform;
  targetMinutes: number;
  coverColor: string;
  createdAt: string;
}

export interface Season {
  id: string;
  number: number;
  title: string;
  story: string;
}

export interface Episode {
  id: string;
  /** `null` for a single short or reel: they have no season level. */
  seasonId: string | null;
  title: string;
  summary: string;
  targetMinutes: number;
  status: EpisodeStatus;
  position: number;
}

/** An episode with what its card and tabs need to know about its content. */
export interface EpisodeOverview extends Episode {
  hasStory: boolean;
  scriptLineScenes: number;
  shotCount: number;
  readyShots: number;
}

export interface ScriptScene {
  id: string;
  episodeId: string;
  position: number;
  title: string;
  placeId: string | null;
  /** One narration line per text line. */
  lines: string;
}

export interface Shot {
  id: string;
  sceneId: string;
  position: number;
  camera: string;
  narrationLine: string;
  status: ShotStatus;
  /** Relative to the project folder, e.g. "assets/images/….png". */
  imagePath: string | null;
  characterIds: string[];
}

export interface Scene {
  id: string;
  episodeId: string;
  position: number;
  title: string;
  placeId: string | null;
  shots: Shot[];
}

export interface ImageRef {
  id: string;
  path: string;
}

/** Actors are global: they live in the app's library and can be reused across projects. */
export interface Actor {
  id: string;
  name: string;
  notes: string;
  images: ImageRef[];
}

export interface Character {
  id: string;
  name: string;
  actorId: string | null;
}

export interface Place {
  id: string;
  name: string;
  /** One fixed fact per text line. */
  facts: string;
  images: ImageRef[];
  /** How many storyboard shots are set in this place. */
  shotCount: number;
}

export interface BibleFact {
  id: string;
  fact: string;
  knownBy: string;
  /** Episode number from which this holds, or `null` for "always". */
  fromEpisode: number | null;
}
