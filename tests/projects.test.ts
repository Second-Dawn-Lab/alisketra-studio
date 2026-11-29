import assert from "node:assert/strict";
import { existsSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import {
  DEFAULT_EXPORT_FORMAT,
  exportFileName,
  IMPORT_EXTENSIONS,
} from "../src/data/exportFormats.ts";
import * as actors from "../src/data/repo/actors.ts";
import * as bible from "../src/data/repo/bible.ts";
import * as characters from "../src/data/repo/characters.ts";
import * as episodes from "../src/data/repo/episodes.ts";
import * as places from "../src/data/repo/places.ts";
import * as script from "../src/data/repo/script.ts";
import * as board from "../src/data/repo/storyboard.ts";
import { migrate, PROJECT_MIGRATIONS, readSchemaVersion } from "../src/data/schema.ts";
import * as projectStyle from "../src/data/repo/projectStyle.ts";
import * as styles from "../src/data/repo/styles.ts";
import { syncActors } from "../src/data/services/actorSync.ts";
import {
  createExampleProject,
  EXAMPLE_ACTOR_ID,
  EXAMPLE_WARDROBE,
} from "../src/data/services/example.ts";
import {
  createProject,
  exportProject,
  findImportedCopy,
  importProject,
  openProject,
  readProjectSummary,
} from "../src/data/services/projects.ts";
import type { OpenProject } from "../src/data/services/projects.ts";
import { testEnv } from "./helpers.ts";

/** Every row of every table, for comparing two databases. */
async function dump(open: OpenProject) {
  const tables = await open.workspace.db.select<{ name: string }>(
    "SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name",
  );
  const out: Record<string, unknown[]> = {};
  for (const { name } of tables)
    out[name] = await open.workspace.db.select(`SELECT * FROM ${name} ORDER BY rowid`);
  return out;
}

const series = {
  name: "My Show",
  kind: "series",
  platform: "reels",
  episodes: 8,
  minutes: 2,
} as const;

test("a new series has one season and the chosen episode cards", async (t) => {
  const { host, projects } = testEnv(t);
  const path = await createProject(host, projects, series);
  assert.ok(path.endsWith("My Show.alisketra"));
  assert.ok(existsSync(join(path, "project.db")));
  assert.ok(existsSync(join(path, "assets")));
  const open = await openProject(host, path);
  assert.equal(await readSchemaVersion(open.workspace.db), 6);
  assert.equal((await episodes.getSeason(open.workspace.db))?.number, 1);
  const list = await episodes.listEpisodes(open.workspace.db);
  assert.equal(list.length, 8);
  assert.deepEqual(
    list.map((e) => e.position),
    [0, 1, 2, 3, 4, 5, 6, 7],
  );
});

test("a reel skips the season and has one episode", async (t) => {
  const { host, projects } = testEnv(t);
  const path = await createProject(host, projects, { ...series, name: "Snow", kind: "reel" });
  const open = await openProject(host, path);
  assert.equal(await episodes.getSeason(open.workspace.db), null);
  const list = await episodes.listEpisodes(open.workspace.db);
  assert.equal(list.length, 1);
  assert.equal(list[0].seasonId, null);
  assert.equal(list[0].title, "Snow");
});

test("a second project with the same name gets its own folder", async (t) => {
  const { host, projects } = testEnv(t);
  const first = await createProject(host, projects, series);
  const second = await createProject(host, projects, series);
  assert.notEqual(first, second);
  assert.ok(second.endsWith("My Show (2).alisketra"));
});

test("unsafe names become safe folder names but keep their title", async (t) => {
  const { host, projects } = testEnv(t);
  for (const name of ['..\\..\\evil: "name"?', "CON", "...", "Über Straße 東京"]) {
    const path = await createProject(host, projects, { ...series, name });
    assert.ok(
      readdirSync(projects).some((f) => path.endsWith(f)),
      `${path} must be directly inside the projects folder`,
    );
    assert.equal((await openProject(host, path)).project.name, name.trim());
  }
});

test("opening a folder that is no project fails and adds nothing to it", async (t) => {
  const { host, root } = testEnv(t);
  await assert.rejects(openProject(host, root));
  assert.ok(!existsSync(join(root, "project.db")));
});

test("a database from a newer version is refused", async (t) => {
  const { host, projects } = testEnv(t);
  const path = await createProject(host, projects, series);
  const ws = await host.openWorkspace(path);
  await ws.db.batch([{ sql: "UPDATE meta SET value = '99' WHERE key = 'schema_version'" }]);
  await assert.rejects(migrate(ws.db, PROJECT_MIGRATIONS), /newer version/);
});

test("a failed batch leaves nothing behind", async (t) => {
  const { host, projects } = testEnv(t);
  const open = await openProject(host, await createProject(host, projects, series));
  await assert.rejects(
    open.workspace.db.batch([
      { sql: "UPDATE project SET name = 'changed'" },
      { sql: "INSERT INTO nowhere VALUES (1)" },
    ]),
  );
  assert.equal((await episodes.getProject(open.workspace.db)).name, "My Show");
});

test("the example project matches its description", async (t) => {
  const { host, projects } = testEnv(t);
  const open = await openProject(host, await createExampleProject(host, projects));
  const db = open.workspace.db;
  const list = await episodes.listEpisodes(db);
  assert.equal(list.length, 10);
  assert.deepEqual(
    [list[0].title, list[2].title, list[9].title],
    ["The last bus", "The light", "Last ride"],
  );
  assert.equal(list.filter((e) => e.status === "done").length, 2);
  const third = list[2];
  assert.equal(third.status, "storyboard");
  assert.equal((await script.listScriptScenes(db, third.id)).length, 3);
  const scenes = await board.listScenes(db, third.id);
  assert.equal(scenes.length, 3);
  const shots = scenes.flatMap((s) => s.shots);
  assert.equal(shots.length, 8);
  for (const shot of shots) {
    if (shot.imagePath) assert.ok(existsSync(join(open.path, shot.imagePath)), shot.imagePath);
    assert.equal(shot.status === "not_made", shot.imagePath === null);
  }
  const allPlaces = await places.listPlaces(db);
  assert.equal(allPlaces.length, 1);
  assert.equal(allPlaces[0].name, "Bus stop · night");
  assert.equal(allPlaces[0].facts.split("\n").length, 5);
  assert.deepEqual(
    (await actors.listActors(open.library.db)).map((a) => a.name),
    ["Actor_001"],
  );
  const [mark] = await characters.listCharacters(db);
  assert.equal(mark.actorId, EXAMPLE_ACTOR_ID);
  assert.equal(mark.wardrobe, EXAMPLE_WARDROBE);
  assert.equal((await projectStyle.getProjectStyle(db))?.styleId, "preset:doodle");
  const [lead] = await actors.listActors(open.library.db);
  assert.deepEqual(
    [lead.latest.age, lead.latest.gender, lead.latest.style?.name],
    ["young-adult", "male", "Doodle"],
  );

  const summary = await readProjectSummary(host, open.path);
  assert.equal(summary.subtitle, "Season 1 · 10 episodes · 2 min");
  assert.equal(summary.status, "Episode 3 in storyboard");
});

test("opening the example twice keeps one example actor", async (t) => {
  const { host, projects } = testEnv(t);
  await createExampleProject(host, projects);
  const open = await openProject(host, await createExampleProject(host, projects));
  assert.equal((await actors.listActors(open.library.db)).length, 1);
});

test("changes survive closing and reopening", async (t) => {
  const { host, projects, root, newHost } = testEnv(t);
  const path = await createProject(host, projects, series);
  const open = await openProject(host, path);
  const [first] = await episodes.listEpisodes(open.workspace.db);
  await episodes.setStory(open.workspace.db, first.id, "Once upon a time.");
  const scene = await board.addScene(open.workspace.db, first.id);
  await board.addShot(open.workspace.db, scene);
  await bible.addFact(open.workspace.db, { fact: "It always snows", fromEpisode: 2 });
  host.dispose();

  const again = newHost(join(root, "app"));
  const reopened = await openProject(again, path);
  assert.equal(await episodes.getStory(reopened.workspace.db, first.id), "Once upon a time.");
  assert.equal((await board.listScenes(reopened.workspace.db, first.id))[0].shots.length, 1);
  assert.equal((await bible.listFacts(reopened.workspace.db))[0].fromEpisode, 2);
});

test("export and import give an identical project", async (t) => {
  const { host, projects, root, newHost } = testEnv(t);
  const original = await openProject(host, await createExampleProject(host, projects));
  const { library } = original;
  const version = (await actors.getActor(library.db, EXAMPLE_ACTOR_ID))!.latest.id;
  await actors.uploadActorPicture(library, version, "candidate", pngFile(root));
  await actors.uploadActorPicture(library, version, "reference", pngFile(root));
  const own = await styles.addStyle(library.db, { name: "Ink", prompt: "Black ink" });
  await styles.addStyleReference(library, own, pngFile(root));
  await styles.saveStyleVersion(library.db, own);
  const snapshot = (await styles.latestSnapshot(library.db, own))!;
  await actors.setActorStyle(library, version, snapshot);
  await projectStyle.setProjectStyle(original.workspace, library, snapshot);
  const zip = join(root, "export.zip");
  await exportProject(host, original, zip);
  const before = await dump(original);
  // A reference photo of a real person stays in the studio library.
  assert.equal(
    (await original.workspace.db.select("SELECT * FROM candidate WHERE slot = 'reference'")).length,
    0,
  );

  // Another computer: an empty studio library.
  const other = newHost(join(root, "other-app"));
  const imported = await importProject(other, zip, join(root, "other-projects"));
  assert.deepEqual(await dump(imported), before);
  const [actor] = await actors.listActors(imported.library.db);
  assert.equal(actor.name, "Actor_001");
  const pictures = await actors.listActorPictures(imported.library.db, actor.latest.id);
  assert.deepEqual(
    pictures.map((p) => p.slot),
    ["candidate"],
  );
  assert.ok(existsSync(join(imported.library.root, pictures[0].path)));
  assert.ok(existsSync(join(imported.library.root, actor.latest.style!.references[0])));
  const style = (await projectStyle.getProjectStyle(imported.workspace.db))!;
  assert.ok(existsSync(join(imported.path, style.references[0])));
  for (const f of readdirSync(join(original.path, "assets", "images"))) {
    assert.ok(existsSync(join(imported.path, "assets", "images", f)));
  }
});

test("a change to an actor reaches the project's copy", async (t) => {
  const { host, projects, root } = testEnv(t);
  const open = await openProject(host, await createExampleProject(host, projects));
  const { library, workspace } = open;
  const version = (await actors.getActor(library.db, EXAMPLE_ACTOR_ID))!.latest.id;
  await actors.uploadActorPicture(library, version, "closeup", pngFile(root));
  await syncActors(workspace, library);
  const [first] = await actors.listActorPictures(workspace.db, version);
  assert.ok(existsSync(join(open.path, first.path)));
  await actors.removeActorPicture(library, version, first.candidateId);
  await actors.updateVersion(library.db, version, { face: "a new face" });
  await syncActors(workspace, library);
  assert.equal((await actors.listActors(workspace.db))[0].latest.face, "a new face");
  assert.ok(!existsSync(join(open.path, first.path)));
  assert.equal(
    (await workspace.db.select("SELECT * FROM image WHERE path = ?", [first.path])).length,
    0,
  );
});

test("a deleted actor stays deleted, unless a project that has them is imported", async (t) => {
  const { host, projects, root } = testEnv(t);
  const open = await openProject(host, await createExampleProject(host, projects));
  const zip = join(root, "export.zip");
  await exportProject(host, open, zip);
  await actors.deleteActor(open.library, EXAMPLE_ACTOR_ID);
  await host.closeWorkspace(open.path);

  const reopened = await openProject(host, open.path);
  assert.equal((await actors.listActors(reopened.library.db)).length, 0);
  assert.equal((await characters.listCharacters(reopened.workspace.db))[0].actorId, null);

  const imported = await importProject(host, zip, join(root, "imports"));
  assert.equal((await actors.listActors(imported.library.db)).length, 1);
  assert.equal(
    (await characters.listCharacters(imported.workspace.db))[0].actorId,
    EXAMPLE_ACTOR_ID,
  );
});

test("opening an export again finds the copy the user already has", async (t) => {
  const { host, projects, root } = testEnv(t);
  const mine = await openProject(host, await createProject(host, projects, series));
  const other = await openProject(
    host,
    await createProject(host, projects, { ...series, name: "Other" }),
  );
  const file = join(root, "sent.alisketra");
  await exportProject(host, mine, file);
  const gone = join(root, "Gone.alisketra");
  assert.equal(await findImportedCopy(host, file, [gone, other.path, mine.path]), mine.path);
  assert.equal(await findImportedCopy(host, file, [gone, other.path]), null);
});

test("an export is named after the project, with the chosen ending", () => {
  assert.equal(exportFileName("Last Ride", DEFAULT_EXPORT_FORMAT), "Last Ride.alisketra");
  assert.equal(exportFileName("Snow: Reel?", "zip"), "Snow Reel.zip");
  assert.deepEqual(IMPORT_EXTENSIONS, ["alisketra", "zip"]);
});

test("importing something that is no project leaves no folder behind", async (t) => {
  const { host, root } = testEnv(t);
  const junk = join(root, "junk");
  const { mkdirSync } = await import("node:fs");
  mkdirSync(junk);
  writeFileSync(join(junk, "readme.txt"), "not a project");
  await assert.rejects(importProject(host, junk, join(root, "imports")));
  assert.ok(!existsSync(join(root, "imports", "Imported.alisketra")));
});

function pngFile(dir: string): string {
  const file = join(dir, "picked.png");
  writeFileSync(file, Buffer.from("89504e470d0a1a0a", "hex"));
  return file;
}
