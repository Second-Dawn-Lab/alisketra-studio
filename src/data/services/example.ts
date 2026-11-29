// "Open example project": Last Ride, a season of ten episodes with episode 3 under way.

import type { Host, Statement, Workspace } from "../database.ts";
import { addActor, getActor, setActorStyle, updateVersion } from "../repo/actors.ts";
import { setProjectStyle } from "../repo/projectStyle.ts";
import { presetSnapshot } from "../repo/styles.ts";
import { findPreset } from "../styles/presets.ts";
import { newId } from "../util.ts";
import { syncActors } from "./actorSync.ts";
import { exampleShotSvg, type ExampleShot } from "./exampleArt.ts";
import { createProjectFrom, openLibrary } from "./projects.ts";
import type { ShotStatus } from "../types.ts";

export const EXAMPLE_NAME = "Last Ride";
export const EXAMPLE_ACTOR_ID = "00000000-0000-4000-8000-0000000ac001";
export const EXAMPLE_WARDROBE =
  "a mustard yellow puffer jacket, dark blue jeans, a red scarf and brown boots";

const TITLES = [
  "The last bus",
  "Footsteps",
  "The light",
  "The other road",
  "Ice on the glass",
  "Who waits",
  "The driver",
  "Old tickets",
  "The town forgets",
  "Last ride",
];

const SEASON_STORY = `A boy misses the last bus on a snowy night and follows a light into the forest. Each night he goes back, the town has changed a little more, and someone at the bus stop starts to remember him.

Episodes 1–3: he waits, hears footsteps, and finds the light.
Episodes 4–6: the forest girl, the old tickets, the bus that stopped running years ago.
Episodes 7–10: the driver returns, the town forgets him, and he takes the last ride.`;

const EPISODE_3_STORY = `The last bus was supposed to come at ten. By ten fifteen, the road was still empty in both directions, and the snow had swallowed every sound except the hum of the streetlamp.

Then came footsteps, slow ones, crunching through the snow behind the shelter. When he turned around, there was no one. Only a small light, flickering between the pines.

He told himself he would only look. He left the bus stop anyway.`;

const BRIEFS: Record<number, string> = {
  1: "He misses the last bus and decides to wait it out.",
  2: "Someone is walking behind the shelter, but the snow shows no tracks.",
  3: "He finds the light in the forest and leaves the bus stop for the first time.",
  4: "The light leads to a second road that is on no map.",
};

const SCRIPT = [
  {
    title: "Waiting",
    atBusStop: true,
    lines: [
      "The last bus was supposed to come at ten.",
      "Ten fifteen. Still nothing.",
      "The road was empty in both directions.",
    ],
  },
  {
    title: "The sound",
    atBusStop: true,
    lines: [
      "He sat down on the frozen bench.",
      "The streetlamp hummed. The snow swallowed every other sound.",
      "Footsteps. Slow ones, crunching through the snow.",
    ],
  },
  {
    title: "The light",
    atBusStop: false,
    lines: [
      "No one was there. Only a small light, flickering between the pines.",
      "He told himself he would only look. He left the bus stop anyway.",
    ],
  },
];

type SeedShot = [
  camera: string,
  art: ExampleShot | null,
  status: ShotStatus,
  line: string,
  withLead: boolean,
];

const BOARD: SeedShot[][] = [
  [
    ["wide", "wide", "ready", "The last bus was supposed to come at ten.", true],
    ["close-up", "closeup", "ready", "Ten fifteen. Still nothing.", true],
    ["side", "side", "ready", "The road was empty in both directions.", false],
  ],
  [
    ["medium", "medium", "needs_fix", "He sat down on the frozen bench.", true],
    [
      "wide",
      "lamp",
      "ready",
      "The streetlamp hummed. The snow swallowed every other sound.",
      false,
    ],
    ["back", "back", "ready", "Footsteps. Slow ones, crunching through the snow.", true],
  ],
  [
    [
      "medium",
      null,
      "not_made",
      "No one was there. Only a small light, flickering between the pines.",
      true,
    ],
    [
      "wide",
      null,
      "not_made",
      "He told himself he would only look. He left the bus stop anyway.",
      true,
    ],
  ],
];

const FACTS: [fact: string, knownBy: string, fromEpisode: number | null][] = [
  ["The last bus stopped running years ago", "The audience learns this in episode 9", null],
  ["The light belongs to the girl in the forest", "Mark learns this in episode 5", null],
  ["Mark loses his scarf", "Everyone", 4],
];

export async function createExampleProject(host: Host, parentDir: string): Promise<string> {
  const library = await openLibrary(host);
  await library.db.batch([
    { sql: "DELETE FROM deleted_actor WHERE id = ?", params: [EXAMPLE_ACTOR_ID] },
  ]);
  const exists = await library.db.select("SELECT 1 FROM actor WHERE id = ?", [EXAMPLE_ACTOR_ID]);
  const doodle = presetSnapshot(findPreset("preset:doodle")!);
  if (!exists.length) {
    await addActor(library.db, "Actor_001", EXAMPLE_ACTOR_ID);
    const { latest } = (await getActor(library.db, EXAMPLE_ACTOR_ID))!;
    await updateVersion(library.db, latest.id, {
      age: "young-adult",
      gender: "male",
      face: "Spiky dark brown hair, a round face, small dark eyes and a friendly, slightly shy look.",
    });
    await setActorStyle(library, latest.id, doodle);
  }

  const fill = async (workspace: Workspace, episodeIds: string[], seasonId: string | null) => {
    const placeId = newId();
    const leadId = newId();
    const third = episodeIds[2];
    const statements: Statement[] = [
      { sql: "UPDATE season SET story = ? WHERE id = ?", params: [SEASON_STORY, seasonId] },
      {
        sql: "INSERT INTO place (id, name, facts, position) VALUES (?, ?, ?, 0)",
        params: [
          placeId,
          "Bus stop · night",
          "Glass shelter\nNo bench\nStreetlamp on the left\nEmpty two-lane road in front\nPine forest behind",
        ],
      },
      {
        sql: "INSERT INTO character (id, name, actor_id, wardrobe, position) VALUES (?, 'Mark', ?, ?, 0)",
        params: [leadId, EXAMPLE_ACTOR_ID, EXAMPLE_WARDROBE],
      },
      {
        sql: "INSERT INTO episode_story (episode_id, text) VALUES (?, ?)",
        params: [third, EPISODE_3_STORY],
      },
      { sql: "UPDATE episode SET status = 'storyboard' WHERE id = ?", params: [third] },
    ];
    for (const [number, summary] of Object.entries(BRIEFS)) {
      statements.push({
        sql: "UPDATE episode SET summary = ? WHERE id = ?",
        params: [summary, episodeIds[Number(number) - 1]],
      });
    }
    for (const index of [0, 1]) {
      statements.push(
        { sql: "UPDATE episode SET status = 'done' WHERE id = ?", params: [episodeIds[index]] },
        {
          sql: "INSERT INTO episode_story (episode_id, text) VALUES (?, ?)",
          params: [episodeIds[index], BRIEFS[index + 1]],
        },
      );
    }
    SCRIPT.forEach((scene, position) =>
      statements.push({
        sql: "INSERT INTO script_scene (id, episode_id, position, title, place_id, lines) VALUES (?, ?, ?, ?, ?, ?)",
        params: [
          newId(),
          third,
          position,
          scene.title,
          scene.atBusStop ? placeId : null,
          scene.lines.join("\n"),
        ],
      }),
    );

    for (const [sceneIndex, shots] of BOARD.entries()) {
      const sceneId = newId();
      statements.push({
        sql: "INSERT INTO scene (id, episode_id, position, title, place_id) VALUES (?, ?, ?, ?, ?)",
        params: [
          sceneId,
          third,
          sceneIndex,
          SCRIPT[sceneIndex].title,
          SCRIPT[sceneIndex].atBusStop ? placeId : null,
        ],
      });
      for (const [position, [camera, art, status, line, withLead]] of shots.entries()) {
        const shotId = newId();
        let image: string | null = null;
        if (art) {
          image = `assets/images/${newId()}.svg`;
          await workspace.files.writeText(image, exampleShotSvg(art));
        }
        statements.push({
          sql: `INSERT INTO shot (id, scene_id, position, camera, narration_line, status, image_path)
                VALUES (?, ?, ?, ?, ?, ?, ?)`,
          params: [shotId, sceneId, position, camera, line, status, image],
        });
        if (withLead) {
          statements.push({
            sql: "INSERT INTO shot_character (shot_id, character_id) VALUES (?, ?)",
            params: [shotId, leadId],
          });
        }
      }
    }
    FACTS.forEach(([fact, knownBy, fromEpisode], position) =>
      statements.push({
        sql: "INSERT INTO bible_fact (id, fact, known_by, from_episode, position) VALUES (?, ?, ?, ?, ?)",
        params: [newId(), fact, knownBy, fromEpisode, position],
      }),
    );
    await workspace.db.batch(statements);
    await setProjectStyle(workspace, library, doodle);
    await syncActors(workspace, library);
  };

  return createProjectFrom(
    host,
    parentDir,
    EXAMPLE_NAME,
    { kind: "series", platform: "reels", minutes: 2, episodeTitles: TITLES },
    fill,
  );
}
