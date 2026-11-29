// What the AI would receive for the screen the user is looking at. Nothing is sent anywhere yet: the side chat shows
// this, and a real assistant (or an MCP server) can use it as is.

import type { Database } from "../database.ts";
import { listActors } from "../repo/actors.ts";
import { factsForEpisode, listFacts } from "../repo/bible.ts";
import { listCharacters } from "../repo/characters.ts";
import { getProjectStyle } from "../repo/projectStyle.ts";
import { getStyle, listStyleOptions } from "../repo/styles.ts";
import { ageGenderLabel } from "../identity.ts";
import { styleText } from "../prompts.ts";
import { getProject, getSeason, getStory, listEpisodes } from "../repo/episodes.ts";
import { listPlaces } from "../repo/places.ts";
import { listScriptScenes } from "../repo/script.ts";
import { listScenes, shotNumbers } from "../repo/storyboard.ts";
import { EPISODE_TABS, statusLabel, type EpisodeTab } from "../status.ts";
import type { Actor, BibleFact, Character, EpisodeOverview, Place, Scene } from "../types.ts";
import { hasSeasons, KIND_LABELS, PLATFORM_LABELS, targetShots, targetWords } from "../wizard.ts";

export type AiScreen =
  | { screen: "season" }
  | { screen: "season-story" }
  | { screen: "episode"; episodeId: string; tab: EpisodeTab; shotId?: string }
  | { screen: "cast" }
  | { screen: "places" }
  | { screen: "props" }
  | { screen: "sandbox" }
  | { screen: "bible" }
  // The studio library, opened from inside the project.
  | { screen: "actors" }
  | { screen: "actor"; actorId: string }
  | { screen: "styles" }
  | { screen: "style"; styleId: string };

export interface AiContextSection {
  /** Short name used in "reads season story + …". */
  name: string;
  text: string;
}

export interface AiContext {
  /** Where the user is, e.g. "Ep 3 › Script" or "Ep 3 › Shot 5". */
  label: string;
  sections: AiContextSection[];
}

export interface AiSources {
  project: Database;
  library: Database;
}

/** Sections without content are left out, so the list of what the AI reads is honest. */
const section = (name: string, text: string): AiContextSection[] =>
  text.trim() ? [{ name, text: text.trim() }] : [];

const bibleText = (facts: BibleFact[]) =>
  facts
    .filter((f) => f.fact.trim())
    .map(
      (f) =>
        `- ${f.fact}${f.knownBy ? ` (known by: ${f.knownBy})` : ""}${f.fromEpisode ? ` [from episode ${f.fromEpisode}]` : ""}`,
    )
    .join("\n");

const episodeList = (episodes: EpisodeOverview[]) =>
  episodes
    .map((e, i) => `${i + 1}. ${e.title} [${statusLabel(e)}]${e.summary ? `: ${e.summary}` : ""}`)
    .join("\n");

const placeText = (places: Place[]) =>
  places.map((p) => `${p.name}\n${p.facts}`.trim()).join("\n\n");

const actorText = (actor: Actor) => {
  const version = actor.approved ?? actor.latest;
  return [ageGenderLabel(version), version.face.trim()].filter(Boolean).join(". ");
};

function castText(characters: Character[], actors: Actor[]): string {
  return characters
    .map((c) => {
      const actor = actors.find((a) => a.id === c.actorId);
      const played = actor ? ` (played by ${actor.name}: ${actorText(actor)})` : "";
      return `- ${c.name}${played}${c.wardrobe ? `, wears ${c.wardrobe}` : ""}`;
    })
    .join("\n");
}

function boardText(scenes: Scene[], places: Place[]): string {
  const numbers = shotNumbers(scenes);
  return scenes
    .map((scene, i) => {
      const place = places.find((p) => p.id === scene.placeId)?.name;
      const shots = scene.shots.map(
        (s) => `  Shot ${numbers.get(s.id)} · ${s.camera} [${s.status}]: ${s.narrationLine}`,
      );
      return [`Scene ${i + 1} · ${scene.title}${place ? ` (${place})` : ""}`, ...shots].join("\n");
    })
    .join("\n");
}

export async function getAiContext(screen: AiScreen, sources: AiSources): Promise<AiContext> {
  const db = sources.project;
  const [project, season, episodes, facts, places, characters, actors, style] = await Promise.all([
    getProject(db),
    getSeason(db),
    listEpisodes(db),
    listFacts(db),
    listPlaces(db),
    listCharacters(db),
    listActors(sources.library),
    getProjectStyle(db),
  ]);
  const about = section(
    "project",
    `${project.name}: ${KIND_LABELS[project.kind]} for ${PLATFORM_LABELS[project.platform]}`,
  );
  const seasonStory = section("season story", season?.story ?? "");
  const allEpisodes = section(
    "episode list",
    hasSeasons(project.kind) ? episodeList(episodes) : "",
  );
  const bible = (episode?: number) =>
    section("story bible", bibleText(factsForEpisode(facts, episode)));

  switch (screen.screen) {
    case "season":
      return {
        label: "Season overview",
        sections: [...about, ...seasonStory, ...allEpisodes, ...bible()],
      };
    case "season-story":
      return {
        label: "Season story",
        sections: [...about, ...seasonStory, ...allEpisodes, ...bible()],
      };
    case "actors":
      return {
        label: "Actors",
        sections: [
          ...about,
          ...section("actors", actors.map((a) => `- ${a.name}: ${actorText(a)}`).join("\n")),
          ...seasonStory,
        ],
      };
    case "actor": {
      const actor = actors.find((a) => a.id === screen.actorId);
      const look = actor?.latest.style;
      return {
        label: `Actors › ${actor?.name ?? "Actor"}`,
        sections: [
          ...about,
          ...section("actor", actor ? `${actor.name}\n${actorText(actor)}\n${actor.notes}` : ""),
          ...section("actor's look", look ? styleText(look) : ""),
          ...seasonStory,
        ],
      };
    }
    case "styles": {
      const options = await listStyleOptions(sources.library);
      return {
        label: "Styles",
        sections: [
          ...about,
          ...section("styles", options.map((o) => `- ${o.name}: ${o.description}`).join("\n")),
          ...seasonStory,
        ],
      };
    }
    case "style": {
      const edited = await getStyle(sources.library, screen.styleId);
      return {
        label: `Styles › ${edited?.name ?? "Style"}`,
        sections: [...about, ...section("style", edited ? styleText(edited) : ""), ...seasonStory],
      };
    }
    case "cast":
      return {
        label: "Cast",
        sections: [...about, ...section("cast", castText(characters, actors)), ...seasonStory],
      };
    case "places":
      return {
        label: "Places",
        sections: [...about, ...section("places", placeText(places)), ...seasonStory],
      };
    case "props":
      return { label: "Props", sections: [...about, ...seasonStory] };
    case "sandbox":
      return { label: "Sandbox", sections: [...about, ...seasonStory] };
    case "bible":
      return {
        label: "Story bible",
        sections: [...about, ...bible(), ...seasonStory, ...allEpisodes],
      };
    case "episode":
      break;
  }

  const index = episodes.findIndex((e) => e.id === screen.episodeId);
  const episode = episodes[index];
  if (!episode) return { label: "Episode", sections: about };
  const number = index + 1;
  const prefix = hasSeasons(project.kind) ? `Ep ${number}` : KIND_LABELS[project.kind];
  const [story, script, scenes] = await Promise.all([
    getStory(db, episode.id),
    listScriptScenes(db, episode.id),
    listScenes(db, episode.id),
  ]);

  const projectStyle = section("project style", style ? styleText(style) : "");
  const brief = section(
    "episode brief",
    `${episode.title}\n${episode.summary}\nTarget: ${episode.targetMinutes} min, about ${targetShots(episode.targetMinutes)} shots and ${targetWords(episode.targetMinutes)} narration words`,
  );
  const episodeStory = section("episode story", story);
  const scriptSection = section(
    "script",
    script
      .map((s, i) => {
        const place = places.find((p) => p.id === s.placeId)?.name;
        return `Scene ${i + 1} · ${s.title}${place ? ` (${place})` : ""}\n${s.lines}`;
      })
      .join("\n\n"),
  );
  const board = section("storyboard", boardText(scenes, places));
  const usedPlaceIds = new Set([...script, ...scenes].map((s) => s.placeId));
  const usedPlaces = section(
    "place facts",
    placeText(places.filter((p) => usedPlaceIds.has(p.id))),
  );
  const cast = section("cast", castText(characters, actors));

  if (screen.shotId) {
    const flat = scenes.flatMap((scene) => scene.shots.map((shot) => ({ scene, shot })));
    const at = flat.findIndex((f) => f.shot.id === screen.shotId);
    const found = flat[at];
    if (found) {
      const place = places.find((p) => p.id === found.scene.placeId);
      const inShot = characters.filter((c) => found.shot.characterIds.includes(c.id));
      const around = flat
        .slice(Math.max(0, at - 1), at + 2)
        .filter((f) => f.shot.id !== found.shot.id)
        .map((f) => `Shot ${flat.indexOf(f) + 1}: ${f.shot.narrationLine}`)
        .join("\n");
      return {
        label: `${prefix} › Shot ${at + 1}`,
        sections: [
          ...about,
          ...section(
            "this shot",
            `Scene: ${found.scene.title}\nCamera: ${found.shot.camera}\nStatus: ${found.shot.status}\nNarration: ${found.shot.narrationLine}`,
          ),
          ...section("neighbouring shots", around),
          ...section("place facts", place ? placeText([place]) : ""),
          ...section("cast in shot", castText(inShot, actors)),
          ...bible(number),
        ],
      };
    }
  }

  const label = `${prefix} › ${EPISODE_TABS.find((t) => t.id === screen.tab)?.label}`;
  const byTab: Record<EpisodeTab, AiContextSection[]> = {
    story: [
      ...seasonStory,
      ...section(
        "previous episode",
        index > 0 ? `${episodes[index - 1].title}\n${episodes[index - 1].summary}` : "",
      ),
      ...brief,
      ...episodeStory,
      ...bible(number),
    ],
    script: [
      ...seasonStory,
      ...brief,
      ...episodeStory,
      ...scriptSection,
      ...usedPlaces,
      ...bible(number),
    ],
    storyboard: [
      ...projectStyle,
      ...episodeStory,
      ...scriptSection,
      ...board,
      ...usedPlaces,
      ...cast,
      ...bible(number),
    ],
    voice: [...brief, ...scriptSection, ...board],
    preview: [...brief, ...board],
  };
  return { label, sections: [...about, ...byTab[screen.tab]] };
}
