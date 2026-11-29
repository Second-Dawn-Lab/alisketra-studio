import assert from "node:assert/strict";
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import * as characters from "../src/data/repo/characters.ts";
import * as episodes from "../src/data/repo/episodes.ts";
import * as places from "../src/data/repo/places.ts";
import * as board from "../src/data/repo/storyboard.ts";
import { createProject, openProject } from "../src/data/services/projects.ts";
import { testEnv } from "./helpers.ts";

async function setup(t: TestContext) {
  const env = testEnv(t);
  const open = await openProject(
    env.host,
    await createProject(env.host, env.projects, {
      name: "Board",
      kind: "series",
      platform: "youtube",
      episodes: 6,
      minutes: 1,
    }),
  );
  const db = open.workspace.db;
  const [episode] = await episodes.listEpisodes(db);
  const a = await board.addScene(db, episode.id);
  const b = await board.addScene(db, episode.id);
  const [s1, s2, s3] = [
    await board.addShot(db, a),
    await board.addShot(db, a),
    await board.addShot(db, b),
  ];
  /** Scenes as lists of shot ids; also checks that positions have no gaps. */
  const layout = async () => {
    const scenes = await board.listScenes(db, episode.id);
    scenes.forEach((scene, i) => {
      assert.equal(scene.position, i);
      scene.shots.forEach((shot, j) => assert.equal(shot.position, j));
    });
    return scenes.map((s) => s.shots.map((x) => x.id));
  };
  const picture = join(env.root, "picture.JPG");
  writeFileSync(picture, "jpg");
  return { env, open, db, episode, a, b, s1, s2, s3, layout, picture };
}

test("shots move within and between scenes", async (t) => {
  const { db, a, b, s1, s2, s3, layout } = await setup(t);
  await board.moveShot(db, s1, a, 1);
  assert.deepEqual(await layout(), [[s2, s1], [s3]]);
  await board.moveShot(db, s2, b, 0);
  assert.deepEqual(await layout(), [[s1], [s2, s3]]);
  await board.moveShot(db, s1, b, 99);
  assert.deepEqual(await layout(), [[], [s2, s3, s1]]);
  await board.moveShot(db, s3, a, 0);
  assert.deepEqual(await layout(), [[s3], [s2, s1]]);
});

test("the move buttons step across scene borders", async (t) => {
  const { db, s1, s2, s3, layout } = await setup(t);
  await board.stepShot(db, s2, 1);
  assert.deepEqual(await layout(), [[s1], [s2, s3]]);
  await board.stepShot(db, s2, -1);
  assert.deepEqual(await layout(), [[s1, s2], [s3]]);
  await board.stepShot(db, s1, -1); // already first
  await board.stepShot(db, s3, 1); // already last
  assert.deepEqual(await layout(), [[s1, s2], [s3]]);
});

test("shot numbers follow the order", async (t) => {
  const { db, episode, a, b, s1, s2, s3 } = await setup(t);
  await board.moveScene(db, b, 0);
  const scenes = await board.listScenes(db, episode.id);
  assert.deepEqual(
    scenes.map((s) => s.id),
    [b, a],
  );
  const numbers = board.shotNumbers(scenes);
  assert.deepEqual([numbers.get(s3), numbers.get(s1), numbers.get(s2)], [1, 2, 3]);
});

test("upload copies the picture into assets and marks the shot ready", async (t) => {
  const { open, db, episode, s1, picture } = await setup(t);
  await board.uploadShotImage(open.workspace, s1, picture);
  const shot = (await board.listScenes(db, episode.id))[0].shots[0];
  assert.equal(shot.status, "ready");
  assert.match(shot.imagePath!, /^assets\/images\/[0-9a-f-]+\.jpg$/);
  assert.ok(existsSync(join(open.path, shot.imagePath!)));
  assert.equal((await episodes.getEpisode(db, episode.id))?.readyShots, 1);

  await assert.rejects(board.uploadShotImage(open.workspace, s1, "notes.txt"), /PNG, JPEG/);
});

test("a replaced or deleted picture is removed only when no shot uses it", async (t) => {
  const { open, db, episode, a, s1, picture } = await setup(t);
  await board.uploadShotImage(open.workspace, s1, picture);
  const first = (await board.listScenes(db, episode.id))[0].shots[0].imagePath!;
  const copy = await board.duplicateShot(db, s1);
  const shots = (await board.listScenes(db, episode.id))[0].shots;
  assert.equal(shots[1].id, copy);
  assert.equal(shots[1].imagePath, first);

  await board.deleteShot(open.workspace, s1);
  assert.ok(existsSync(join(open.path, first)), "the copy still uses it");
  await board.uploadShotImage(open.workspace, copy!, picture);
  assert.ok(!existsSync(join(open.path, first)), "nothing uses it any more");
  const second = (await board.listScenes(db, episode.id))[0].shots[0].imagePath!;
  await board.deleteScene(open.workspace, a);
  assert.ok(!existsSync(join(open.path, second)));
});

test("deleting a scene or an episode takes its shots with it and closes the gap", async (t) => {
  const { open, db, episode, a, s3, layout } = await setup(t);
  await board.deleteScene(open.workspace, a);
  assert.deepEqual(await layout(), [[s3]]);
  await episodes.deleteEpisode(open.workspace, episode.id);
  assert.equal((await db.select("SELECT * FROM shot")).length, 0);
  assert.deepEqual(
    (await episodes.listEpisodes(db)).map((e) => e.position),
    [0, 1, 2, 3, 4],
  );
});

test("characters in a shot, and places that are deleted", async (t) => {
  const { open, db, episode, a, s1 } = await setup(t);
  const character = await characters.addCharacter(db, "Mark");
  await board.setShotCharacter(db, s1, character, true);
  await board.setShotCharacter(db, s1, character, true);
  const place = await places.addPlace(db, "Stop");
  await board.updateScene(db, a, { placeId: place });
  assert.equal((await places.listPlaces(db))[0].shotCount, 2);
  assert.deepEqual((await board.listScenes(db, episode.id))[0].shots[0].characterIds, [character]);

  await places.deletePlace(open.workspace, place);
  await characters.deleteCharacter(open.workspace, character);
  const scene = (await board.listScenes(db, episode.id))[0];
  assert.equal(scene.placeId, null);
  assert.deepEqual(scene.shots[0].characterIds, []);
});

test("episode status follows the content, and done is the user's choice", async (t) => {
  const { open, db, episode, a, b } = await setup(t);
  const status = async () => (await episodes.getEpisode(db, episode.id))!.status;
  assert.equal(await status(), "storyboard");
  await board.deleteScene(open.workspace, a);
  await board.deleteScene(open.workspace, b);
  assert.equal(await status(), "outline");
  await episodes.setStory(db, episode.id, " \n ");
  assert.equal(await status(), "outline");
  await episodes.setStory(db, episode.id, "A story.");
  assert.equal(await status(), "story");
  await episodes.setDone(db, episode.id, true);
  await episodes.setStory(db, episode.id, "");
  assert.equal(await status(), "done");
  await episodes.setDone(db, episode.id, false);
  assert.equal(await status(), "outline");
});

test("episodes can be reordered and added", async (t) => {
  const { db } = await setup(t);
  const before = await episodes.listEpisodes(db);
  await episodes.moveEpisode(db, before[5].id, 0);
  const added = await episodes.addEpisode(db);
  const after = await episodes.listEpisodes(db);
  assert.deepEqual(
    after.map((e) => e.id),
    [before[5].id, ...before.slice(0, 5).map((e) => e.id), added],
  );
});
