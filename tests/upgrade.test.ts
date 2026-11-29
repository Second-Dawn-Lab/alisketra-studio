// Databases made by earlier versions are upgraded, keep their data and leave a backup.

import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { openNodeDatabase } from "../node/nodeHost.ts";
import * as actors from "../src/data/repo/actors.ts";
import { sourceBadge } from "../src/data/repo/images.ts";
import { getProjectStyle } from "../src/data/repo/projectStyle.ts";
import { listStyles } from "../src/data/repo/styles.ts";
import {
  LIBRARY_MIGRATIONS,
  migrate,
  PROJECT_MIGRATIONS,
  readSchemaVersion,
} from "../src/data/schema.ts";
import { openLibrary, openProject } from "../src/data/services/projects.ts";
import { testEnv, type TestEnv } from "./helpers.ts";

const row = (id: string) =>
  `INSERT INTO project (id, name, kind, platform, target_minutes, cover_color, created_at)
   VALUES ('${id}', 'Old', 'reel', 'reels', 1, '#000000', '2026-11-28')`;

async function oldProject(env: TestEnv, version: number, statements: string[]) {
  const path = await env.host.createProjectFolder(env.projects, "Old");
  const old = await env.host.openWorkspace(path, { create: true });
  await migrate(old.db, PROJECT_MIGRATIONS.slice(0, version));
  await old.db.batch(
    [row("p"), ...statements].map((sql) => (typeof sql === "string" ? { sql } : sql)),
  );
  await env.host.closeWorkspace(path);
  return path;
}

test("a project from version 0.1 is upgraded, keeps its data and a backup", async (t) => {
  const env = testEnv(t);
  const path = await oldProject(env, 1, [
    "INSERT INTO actor (id, name) VALUES ('a', 'Someone')",
    "INSERT INTO character (id, name, actor_id, position) VALUES ('c', 'Mark', 'a', 0)",
    "INSERT INTO actor_image (id, actor_id, path, position) VALUES ('i', 'a', 'assets/actors/face.png', 0)",
  ]);
  mkdirSync(join(path, "assets", "actors"), { recursive: true });
  writeFileSync(join(path, "assets", "actors", "face.png"), "png");

  const open = await openProject(env.host, path);
  assert.equal(await readSchemaVersion(open.workspace.db), 6);
  assert.equal(open.project.name, "Old");
  assert.equal(await getProjectStyle(open.workspace.db), null);
  // The library did not know the actor: it learns it from the project, with the picture as its cover.
  const [actor] = await actors.listActors(open.library.db);
  assert.deepEqual(
    [actor.name, actor.latest.number, actor.latest.status, actor.coverPath],
    ["Someone", 1, "draft", "assets/actors/face.png"],
  );
  const backup = openNodeDatabase(join(path, "project.v1-backup.db"));
  assert.equal(await readSchemaVersion(backup), 1);
  backup.close();
});

test("a library from version 0.2's first form keeps candidates and descriptions", async (t) => {
  const env = testEnv(t);
  const old = await env.host.library();
  await migrate(old.db, LIBRARY_MIGRATIONS.slice(0, 2));
  await old.db.batch(
    [
      "INSERT INTO actor (id, name, look, created_at) VALUES ('a', 'Actor_002', 'red hair', '2026-11-28')",
      `INSERT INTO image (id, path, origin, prompt, seed, model, workflow, workflow_version, seconds, created_at)
       VALUES ('g', 'assets/images/g.png', 'generated', 'p', 4, 'm', 'text-to-image', 1, 38.2, '2026-11-28')`,
      "INSERT INTO candidate (id, owner_type, owner_id, image_id) VALUES ('c', 'actor', 'a', 'g')",
    ].map((sql) => ({ sql })),
  );

  const library = await openLibrary(env.host);
  assert.equal(await readSchemaVersion(library.db), 6);
  const [actor] = await actors.listActors(library.db);
  assert.deepEqual([actor.latest.face, actor.latest.style], ["red hair", null]);
  const [picture] = await actors.listActorPictures(library.db, actor.latest.id);
  assert.deepEqual([picture.slot, picture.chosen, picture.seed], ["candidate", false, 4]);
  assert.equal(sourceBadge(picture), "ComfyUI · Qwen-Image-Edit · 38 s");
  assert.equal(actor.coverPath, "assets/images/g.png");
  const backup = openNodeDatabase(join(library.root, "library.v2-backup.db"));
  assert.equal(await readSchemaVersion(backup), 2);
  backup.close();
});

test("an approved style of a project moves to the library, once for equal styles", async (t) => {
  const env = testEnv(t);
  const style = `INSERT INTO style (id, number, status, name, prompt, mood, palette, created_at)
    VALUES ('s', 1, 'approved', 'Winter', 'Blue night doodle', 'quiet', '', '2026-11-28')`;
  const first = await oldProject(env, 2, [style]);
  const second = await oldProject(env, 2, [style]);
  const one = await openProject(env.host, first);
  const two = await openProject(env.host, second);
  const library = await listStyles(one.library.db);
  assert.deepEqual(
    library.map((s) => [s.name, s.version]),
    [["Winter", 1]],
  );
  for (const open of [one, two]) {
    const mine = await getProjectStyle(open.workspace.db);
    assert.deepEqual([mine?.styleId, mine?.prompt], [library[0].id, "Blue night doodle"]);
    assert.deepEqual(await open.workspace.db.select("SELECT * FROM style"), []);
  }
});
