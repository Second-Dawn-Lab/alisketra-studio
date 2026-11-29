// Drawing with the fake engine: styles, the actor photoshoot, costume tests, and what happens to the pictures.

import assert from "node:assert/strict";
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { createFakeEngine } from "../src/data/engines/fake.ts";
import { JobQueue, type JobSpec } from "../src/data/jobs/queue.ts";
import {
  CANDIDATE_SLOT,
  EXPRESSION_TILES,
  readiness,
  TEST_TILES,
  VIEW_TILES,
} from "../src/data/photoshoot.ts";
import { actorCandidatePrompt, styleBoardPrompt, variation } from "../src/data/prompts.ts";
import * as actors from "../src/data/repo/actors.ts";
import * as characters from "../src/data/repo/characters.ts";
import {
  listCandidates,
  removeCandidate,
  sourceBadge,
  sourcesByPath,
} from "../src/data/repo/images.ts";
import { inVersionOrder, lineage, lineageLabel, suggestRedoMode } from "../src/data/redo.ts";
import * as places from "../src/data/repo/places.ts";
import * as projectStyle from "../src/data/repo/projectStyle.ts";
import * as styles from "../src/data/repo/styles.ts";
import {
  actorCandidateJobs,
  actorRedoJobs,
  actorViewJobs,
  costumeJobs,
  styleBoardJobs,
  styleRedoJobs,
  styleSceneJobs,
} from "../src/data/services/generate.ts";
import { createProject, openProject } from "../src/data/services/projects.ts";
import { testEnv } from "./helpers.ts";

const AGREED = "2026-11-29T10:00:00.000Z";
const doodle = () => styles.presetSnapshot(doodlePreset);
const doodlePreset = (await import("../src/data/styles/presets.ts")).findPreset("preset:doodle")!;

async function setup(t: TestContext) {
  const env = testEnv(t);
  const path = await createProject(env.host, env.projects, {
    name: "Show",
    kind: "series",
    platform: "reels",
    episodes: 6,
    minutes: 1,
  });
  const open = await openProject(env.host, path);
  const library = open.library;
  const actorId = await actors.addActor(library.db, "Mira");
  const versionId = (await actors.getActor(library.db, actorId))!.latest.id;
  await actors.updateVersion(library.db, versionId, {
    age: "young-adult",
    gender: "female",
    face: "short black hair, freckles",
  });
  await actors.setActorStyle(library, versionId, doodle());
  // The engine writes into whichever open workspace a picture goes to.
  const engine = createFakeEngine(async (target) => {
    const workspace = await env.host.openWorkspace(
      target.root === library.root ? open.path : target.root,
    );
    await (target.root === library.root ? library : workspace).files.writeText(target.path, "png");
    await env.host.closeWorkspace(workspace.root);
  });
  const context = { engine, library, randomSeed: () => 100 };
  const queue = new JobQueue({ onIdle: () => engine.release() });
  const draw = async (specs: Promise<JobSpec[]>) => {
    queue.add(await specs);
    await queue.whenIdle();
    const failed = queue.getState().jobs.find((j) => j.status === "failed");
    assert.equal(failed, undefined, failed?.problem?.message);
  };
  const pictures = () => actors.listActorPictures(library.db, versionId);
  const upload = () => {
    const file = join(env.root, "mine.png");
    writeFileSync(file, "my picture");
    return file;
  };
  const file = (p: string, root = library.root) => existsSync(join(root, p));
  return {
    env,
    open,
    library,
    actorId,
    versionId,
    engine,
    context,
    queue,
    draw,
    pictures,
    upload,
    file,
  };
}

/** Takes an actor through candidates, master, sheet and test. */
async function shoot(s: Awaited<ReturnType<typeof setup>>) {
  const { context, versionId, library, draw, pictures } = s;
  await draw(actorCandidateJobs(context, versionId, 4));
  const master = (await pictures())[1];
  await actors.chooseActorPicture(library.db, versionId, master.candidateId);
  const slots = (tiles: readonly { slot: string }[]) => tiles.map((t) => t.slot);
  await draw(actorViewJobs(context, versionId, slots(VIEW_TILES)));
  await draw(actorViewJobs(context, versionId, slots(EXPRESSION_TILES)));
  await draw(actorViewJobs(context, versionId, slots(TEST_TILES)));
  for (const p of await pictures()) {
    if (p.slot.startsWith("test:")) {
      await actors.markTestPose(library.db, versionId, p.candidateId, "ok");
    }
  }
}

test("candidates differ from each other and are stored with what made them", async (t) => {
  const { context, versionId, engine, draw, pictures, file } = await setup(t);
  await draw(actorCandidateJobs(context, versionId, 4));
  assert.deepEqual(engine.log, [
    "prepare 4",
    "generate 100",
    "generate 101",
    "generate 102",
    "generate 103",
    "release",
  ]);
  assert.equal(new Set(engine.requests.map((r) => r.prompt)).size, 4);
  const first = (await pictures())[0];
  assert.deepEqual(
    [first.slot, first.chosen, first.origin, first.seed, first.workflow, first.seconds],
    [CANDIDATE_SLOT, false, "generated", 100, "text-to-image", 1.5],
  );
  assert.equal(sourceBadge(first), "ComfyUI · Fake-Model · 2 s");
  // The look, the plain outfit and the studio backdrop; no project is involved.
  assert.match(first.prompt, /a young adult woman, average height/);
  assert.match(first.prompt, /Visual style: Friendly 2D doodle/);
  assert.match(first.prompt, /Wearing a plain grey T-shirt, plain grey trousers/);
  assert.match(first.prompt, /one solid, flat, very light grey colour/);
  // The style's mood and colours are about scenes.
  assert.doesNotMatch(first.prompt, /Mood:|Colours:/);
  assert.match(first.prompt, /Face and body: short black hair, freckles\./);
  assert.ok(file(first.path));
});

test("an actor needs a look and a description or a photo before drawing", async (t) => {
  const { context, library, versionId } = await setup(t);
  const other = await actors.addActor(library.db);
  const empty = (await actors.getActor(library.db, other))!.latest.id;
  await assert.rejects(actorCandidateJobs(context, empty, 4), /Pick a look/);
  await actors.updateVersion(library.db, versionId, { face: " " });
  await assert.rejects(actorCandidateJobs(context, versionId, 4), /Describe the face/);
  await assert.rejects(actorViewJobs(context, versionId, ["closeup"]), /master picture/);
});

test("reference photos steer the candidates in the chosen way", async (t) => {
  const s = await setup(t);
  const { context, library, versionId, engine, draw, upload } = s;
  await actors.updateVersion(library.db, versionId, { face: "" });
  await actors.uploadActorPicture(library, versionId, "reference", upload());
  await draw(actorCandidateJobs(context, versionId, 4));
  assert.equal(engine.requests[0].kind, "sheet");
  assert.equal(engine.requests[0].references.length, 1);
  assert.match(engine.requests[0].prompt, /loose inspiration from the person in Picture 1/);
  await actors.updateVersion(library.db, versionId, {
    referenceMode: "likeness",
    face: "a short beard",
  });
  await actors.confirmPhotos(library.db, versionId, AGREED);
  await actors.uploadActorPicture(library, versionId, "reference", upload(), { consentAt: AGREED });
  await draw(actorCandidateJobs(context, versionId, 4));
  const likeness = engine.requests.slice(4, 8).map((r) => r.prompt);
  // The photo is in charge: no variations, and the description only fills in.
  assert.equal(new Set(likeness).size, 1);
  assert.match(likeness[0], /the exact person shown in Pictures 1 and 2/);
  assert.match(likeness[0], /Where the photo does not show it: a short beard\./);
  assert.doesNotMatch(likeness[0], /Where the description leaves it open|drawn as a character/);
  const third = () =>
    actors.uploadActorPicture(library, versionId, "reference", upload(), { consentAt: AGREED });
  await third();
  await assert.rejects(third(), /at most 3/);
  // A photo is never the cover shown for an actor.
  const other = await actors.addActor(library.db, "Photo only");
  const id = (await actors.getActor(library.db, other))!.latest.id;
  await actors.uploadActorPicture(library, id, "reference", upload());
  assert.equal((await actors.getActor(library.db, other))!.coverPath, null);
});

test("master, sheet and test lead to approval, which locks the version", async (t) => {
  const s = await setup(t);
  const { library, actorId, versionId, context, engine, pictures, upload, file } = s;
  await assert.rejects(actors.approveVersion(library.db, versionId), /Pick a master/);
  await shoot(s);

  const all = await pictures();
  const master = all.find((p) => p.slot === CANDIDATE_SLOT && p.chosen)!;
  const side = all.find((p) => p.slot === "angle:side")!;
  assert.deepEqual([side.chosen, side.workflow, side.references], [true, "sheet", [master.path]]);
  assert.match(side.prompt, /exact same character as in Picture 1.*side profile/);
  // The test also looks at the close-up.
  const walking = all.find((p) => p.slot === "test:2")!;
  assert.equal(walking.references.length, 2);
  assert.deepEqual(
    [readiness(all).sheet, readiness(all).tests, readiness(all).missing],
    [12, 4, []],
  );

  await actors.approveVersion(library.db, versionId);
  const actor = (await actors.getActor(library.db, actorId))!;
  assert.equal(actor.approved?.number, 1);
  assert.equal(actor.coverPath, master.path);
  for (const change of [
    () => actors.updateVersion(library.db, versionId, { face: "other" }),
    () => actors.setActorStyle(library, versionId, doodle()),
    () => actors.chooseActorPicture(library.db, versionId, all[0].candidateId),
    () => actors.removeActorPicture(library, versionId, side.candidateId),
    () => actors.uploadActorPicture(library, versionId, "closeup", upload()),
    () => actors.markTestPose(library.db, versionId, walking.candidateId, "not_ok"),
    () => actorCandidateJobs(context, versionId, 4),
  ]) {
    await assert.rejects(change(), actors.LockedVersionError);
  }
  // The cover photo is the actor's, not a version's.
  await actors.updateActor(library.db, actorId, { coverImageId: side.id });
  assert.equal((await actors.getActor(library.db, actorId))!.coverPath, side.path);

  // Changing an approved actor makes a draft with the same pictures; the approved one keeps all of its own.
  const draft = await actors.newDraft(library.db, actorId);
  assert.equal(await actors.newDraft(library.db, actorId), draft);
  const copy = await actors.listActorPictures(library.db, draft);
  assert.equal(copy.length, all.length);
  await actors.removeActorPicture(
    library,
    draft,
    copy.find((p) => p.slot === "angle:side")!.candidateId,
  );
  assert.ok(file(side.path), "version 1 still uses it");
  assert.equal((await pictures()).length, all.length);
  assert.equal((await actors.getActor(library.db, actorId))!.coverImageId, side.id);
  const changed = (await actors.getActor(library.db, actorId))!;
  assert.deepEqual([changed.approved?.number, changed.latest.number], [1, 2]);

  // A picture still queued for a version that is approved meanwhile is thrown away.
  engine.hold();
  const before = (await actors.listActorPictures(library.db, draft)).length;
  const queue = new JobQueue();
  queue.add(await actorViewJobs(context, draft, ["angle:side"]));
  await new Promise((resolve) => setImmediate(resolve));
  await actors.uploadActorPicture(library, draft, "angle:side", upload());
  await actors.approveVersion(library.db, draft);
  engine.finishAll();
  await queue.whenIdle();
  assert.equal((await actors.listActorPictures(library.db, draft)).length, before + 1);

  await actors.deleteActor(library, actorId);
  assert.ok(!file(side.path) && !file(master.path));
  assert.equal((await library.db.select("SELECT * FROM image")).length, 0);
});

test("must-have features are given extra weight in every picture of the actor", async (t) => {
  const s = await setup(t);
  const { library, versionId, context, engine, draw, pictures } = s;
  await actors.updateVersion(library.db, versionId, { features: "round glasses." });
  await shoot(s);
  const prompts = engine.requests.map((r) => r.prompt);
  assert.equal(prompts.length, 4 + 6 + 6 + 4);
  for (const prompt of prompts) {
    assert.match(prompt, /they must be clearly visible: round glasses\.$/);
  }
  // Said first as well as last, except in the quick edits of the close-up.
  assert.match(
    prompts[0],
    /^A full-body casting.*? Important: always with round glasses\. Full body/,
  );
  assert.match(prompts[4], /: full body.*Important: always with round glasses\./);
  await actors.approveVersion(library.db, versionId);
  const draft = await actors.newDraft(library.db, s.actorId);
  assert.equal((await actors.getVersion(library.db, draft))!.features, "round glasses.");
  await draw(actorCandidateJobs(context, draft, 4));
  assert.ok((await pictures()).length > 0);
});

test("expressions are edits of the close-up portrait", async (t) => {
  const s = await setup(t);
  const { library, versionId, context, engine, draw, pictures, upload } = s;
  await draw(actorCandidateJobs(context, versionId, 4));
  await actors.chooseActorPicture(library.db, versionId, (await pictures())[0].candidateId);
  await assert.rejects(
    actorViewJobs(context, versionId, ["expr:angry"]),
    /made from the close-up portrait/,
  );
  await draw(actorViewJobs(context, versionId, ["closeup"]));
  const closeup = (await pictures()).find((p) => p.slot === "closeup")!;
  await draw(actorViewJobs(context, versionId, ["expr:angry"]));
  const request = engine.requests.at(-1)!;
  assert.deepEqual([request.kind, request.references.map((r) => r.path)], ["edit", [closeup.path]]);
  assert.match(request.prompt, /^Change only the facial expression, to an angry expression/);
  assert.match(request.prompt, /Keep everything else exactly as it is/);
  const angry = (await pictures()).find((p) => p.slot === "expr:angry")!;
  assert.deepEqual([angry.chosen, lineage(angry).source], [true, closeup.path]);

  // A close-up changed while the expression waits: the picture is kept, but not put on the tile.
  s.engine.hold();
  const queue = new JobQueue();
  queue.add(await actorViewJobs(context, versionId, ["expr:happy"]));
  await new Promise((resolve) => setImmediate(resolve));
  await actors.uploadActorPicture(library, versionId, "closeup", upload());
  s.engine.finishAll();
  await queue.whenIdle();
  const happy = (await pictures()).find((p) => p.slot === "expr:happy")!;
  assert.equal(happy.chosen, false);
});

test("redo makes a new version beside the old one, as a quick edit or a redraw", async (t) => {
  const s = await setup(t);
  const { library, versionId, context, engine, draw, pictures } = s;
  await shoot(s);
  const tile = async (slot: string) => (await pictures()).filter((p) => p.slot === slot);
  const [sitting] = await tile("test:1");

  await draw(
    actorRedoJobs(context, versionId, {
      candidateId: sitting.candidateId,
      instruction: "add round glasses",
      mode: "edit",
    }),
  );
  let [old, added] = await tile("test:1");
  assert.deepEqual(
    [old.chosen, old.mark, added.chosen, lineage(added).fresh],
    [true, "ok", false, true],
  );
  assert.deepEqual(
    [engine.requests.at(-1)!.kind, engine.requests.at(-1)!.references.map((r) => r.path)],
    ["edit", [sitting.path]],
  );
  assert.match(engine.requests.at(-1)!.prompt, /^add round glasses\. Change only what this asks/);
  assert.equal(lineageLabel(lineage(added)), "Quick edit: add round glasses");
  await actors.keepCurrentPicture(library.db, versionId, added.candidateId);
  assert.equal(lineage((await tile("test:1"))[1]).fresh, false);

  await draw(
    actorRedoJobs(context, versionId, {
      candidateId: sitting.candidateId,
      instruction: "seen from the side",
      mode: "redraw",
    }),
  );
  const redrawn = engine.requests.at(-1)!;
  assert.deepEqual([redrawn.kind, redrawn.references.length], ["sheet", 2]);
  assert.match(
    redrawn.prompt,
    /^Most important: seen from the side\..*sitting on a plain wooden stool/,
  );
  assert.equal((await tile("test:1")).length, 3);
  [old, added] = [(await tile("test:1"))[0], (await tile("test:1"))[2]];
  await actors.chooseActorPicture(library.db, versionId, added.candidateId);
  const now = await tile("test:1");
  assert.deepEqual(
    now.map((p) => p.chosen),
    [false, false, true],
  );
  assert.equal(lineage(now[2]).fresh, false);

  // An expression drawn again is made from the close-up again.
  const [angry] = await tile("expr:angry");
  await draw(
    actorRedoJobs(context, versionId, {
      candidateId: angry.candidateId,
      instruction: "",
      mode: "redraw",
    }),
  );
  const again = engine.requests.at(-1)!;
  assert.deepEqual(
    [again.kind, again.references[0].path],
    ["edit", (await tile("closeup"))[0].path],
  );
  assert.equal((await tile("expr:angry")).length, 2);

  // Candidates: the new version follows its source.
  const candidates = await tile(CANDIDATE_SLOT);
  await draw(
    actorRedoJobs(context, versionId, {
      candidateId: candidates[0].candidateId,
      instruction: "shorter hair",
      mode: "edit",
    }),
  );
  await draw(
    actorRedoJobs(context, versionId, {
      candidateId: candidates[2].candidateId,
      instruction: "another angle",
      mode: "redraw",
    }),
  );
  const ordered = inVersionOrder(await tile(CANDIDATE_SLOT));
  assert.deepEqual(
    ordered.map((p) => lineage(p).mode ?? "first"),
    ["first", "edit", "first", "first", "redraw", "first"],
  );
  assert.ok(ordered.filter((p) => p.chosen).length === 1, "the master stays the master");
  assert.equal(ordered[4].workflow, "text-to-image");
});

test("the app suggests the way to redo from the instruction", () => {
  for (const small of [
    "add round glasses",
    "change the expression to angry",
    "make the beard longer",
    "red hair",
  ]) {
    assert.equal(suggestRedoMode(small), "edit", small);
  }
  for (const bigger of [
    "",
    "seen from the side",
    "a different pose",
    "walking instead",
    "turned to the left",
    "arms crossed",
    "full body",
    "zoom out",
    "another angle",
    // Taking something away works best drawn again.
    "no glasses",
    "no beard",
    "remove the hat",
    "without the scarf",
    "get rid of the moustache",
  ]) {
    assert.equal(suggestRedoMode(bigger), "redraw", bigger);
  }
});

test("another master picture takes the tiles drawn from the old one out", async (t) => {
  const s = await setup(t);
  const { library, versionId, pictures, upload } = s;
  await shoot(s);
  await actors.uploadActorPicture(library, versionId, "angle:back", upload());
  const other = (await pictures()).find((p) => p.slot === CANDIDATE_SLOT && !p.chosen)!;
  await actors.chooseActorPicture(library.db, versionId, other.candidateId);
  const now = await pictures();
  // Only the upload stays; the others remain as alternatives.
  assert.deepEqual(
    now.filter((p) => p.chosen).map((p) => p.slot),
    [CANDIDATE_SLOT, "angle:back"],
  );
  assert.ok(now.every((p) => p.mark === ""));
  assert.equal(now.filter((p) => p.slot === "angle:side").length, 1);
});

test("a failed or cancelled picture stores nothing and can be retried", async (t) => {
  const { context, versionId, engine, pictures } = await setup(t);
  engine.failNext("memory");
  const queue = new JobQueue();
  const [first] = queue.add(await actorCandidateJobs(context, versionId, 4));
  await queue.whenIdle();
  assert.equal((await pictures()).length, 3);
  queue.retry(first);
  await queue.whenIdle();
  assert.equal((await pictures()).length, 4);

  engine.hold();
  const [held] = queue.add(await actorCandidateJobs(context, versionId, 4));
  await new Promise((resolve) => setImmediate(resolve));
  queue.cancel(held);
  engine.finishAll();
  await queue.whenIdle();
  assert.equal((await pictures()).length, 7);
});

test("a picture drawn for an actor deleted meanwhile is thrown away", async (t) => {
  const { context, actorId, versionId, engine, library } = await setup(t);
  engine.hold();
  const queue = new JobQueue();
  queue.add((await actorCandidateJobs(context, versionId, 4)).slice(0, 1));
  await new Promise((resolve) => setImmediate(resolve));
  await actors.deleteActor(library, actorId);
  engine.finishAll();
  await queue.whenIdle();
  assert.equal(queue.getState().jobs[0].status, "done");
  assert.equal((await library.db.select("SELECT * FROM image")).length, 0);
});

test("a style is tested, saved as versions, and each user keeps its version", async (t) => {
  const { open, library, context, engine, draw, upload, file } = await setup(t);
  const db = library.db;
  const id = await styles.addStyle(db, { name: "Ink" });
  await assert.rejects(styles.saveStyleVersion(db, id), /Describe the style/);
  await assert.rejects(styleBoardJobs(context, id), /Describe the style/);
  await styles.updateStyle(db, id, { prompt: "Black ink drawing", mood: "calm" });
  await draw(styleBoardJobs(context, id));
  const board = (await styles.getStyle(db, id))!.board;
  assert.ok(board && file(board));
  assert.deepEqual([engine.requests[0].width, engine.requests[0].height], [1536, 1024]);
  assert.match(
    engine.requests[0].prompt,
    /2x2 grid.*Drawing style: Black ink drawing\. Mood: calm\./,
  );
  assert.doesNotMatch(engine.requests[0].prompt, /Picture/);

  assert.equal(await styles.saveStyleVersion(db, id), 1);
  assert.equal(await styles.saveStyleVersion(db, id), 1, "nothing changed");
  await projectStyle.setProjectStyle(
    open.workspace,
    library,
    (await styles.latestSnapshot(db, id))!,
  );
  assert.ok(file(board, open.path), "the project has its own copy");

  await styles.updateStyle(db, id, { prompt: "Watercolour" });
  await draw(styleBoardJobs(context, id));
  assert.equal((await styles.getStyle(db, id))!.changed, true);
  assert.equal((await styles.listStyleOptions(db)).at(-1)!.version, 1);
  assert.equal(await styles.saveStyleVersion(db, id), 2);
  const mine = (await projectStyle.getProjectStyle(open.workspace.db))!;
  assert.deepEqual([mine.version, mine.prompt, mine.board], [1, "Black ink drawing", board]);
  const newer = (await projectStyle.newerVersion(db, mine))!;
  assert.equal(newer.version, 2);
  await projectStyle.setProjectStyle(open.workspace, library, newer);
  assert.ok(!file(board, open.path) && file(newer.board, open.path));

  // Deleting the first board does not take it from the version that has it.
  const [first] = await library.db.select<{ id: string }>(
    "SELECT c.id FROM candidate c JOIN image i ON i.id = c.image_id WHERE i.path = ?",
    [board],
  );
  await removeCandidate(library, first.id);
  assert.ok(file(board));

  for (let i = 0; i < 4; i++) await styles.addStyleReference(library, id, upload());
  await assert.rejects(styles.addStyleReference(library, id, upload()), /at most 4/);
  await draw(styleBoardJobs(context, id));
  const board4 = engine.requests.at(-1)!;
  assert.deepEqual([board4.kind, board4.references.length], ["style", 4]);
  assert.match(board4.prompt, /sandy beach.*kitchen.*old man.*dense forest/);
  assert.match(board4.prompt, /only samples of the drawing style.*draw none of the people/);

  // A scene of one's own is drawn from words alone, exactly like a shot.
  await draw(styleSceneJobs(context, id, "a bus stop at night"));
  const scene = engine.requests.at(-1)!;
  assert.deepEqual([scene.kind, scene.references], ["text-to-image", []]);
  assert.match(scene.prompt, /^a bus stop at night\. Drawing style: Watercolour\./);
  assert.doesNotMatch(scene.prompt, /Picture/);

  const current = (await styles.getStyle(db, id))!.board;
  const [chosen] = (await listCandidates(db, styles.styleOwner(id))).filter(
    (p) => p.slot === "board" && p.chosen,
  );
  await draw(
    styleRedoJobs(context, id, {
      candidateId: chosen.candidateId,
      instruction: "warmer light",
      mode: "edit",
    }),
  );
  assert.deepEqual(
    [engine.requests.at(-1)!.kind, engine.requests.at(-1)!.references[0].path],
    ["edit", current],
  );
  assert.equal((await styles.getStyle(db, id))!.board, current, "the old board stays chosen");
  await draw(
    styleRedoJobs(context, id, {
      candidateId: chosen.candidateId,
      instruction: "another composition",
      mode: "redraw",
    }),
  );
  assert.equal(engine.requests.at(-1)!.kind, "style");
  assert.match(engine.requests.at(-1)!.prompt, /^Most important: another composition/);

  await styles.deleteStyle(library, id);
  assert.ok(!file(board) && !file(newer.board));
  assert.ok(file(newer.board, open.path), "the project keeps its style");
  assert.equal((await library.db.select("SELECT * FROM style_version")).length, 0);
});

test("a preset is read-only and can be copied", async (t) => {
  const { library } = await setup(t);
  assert.equal((await styles.listStyleOptions(library.db)).length, 7);
  const copy = await styles.copyPreset(library.db, "preset:doodle");
  await styles.copyPreset(library.db, "preset:doodle");
  const list = await styles.listStyles(library.db);
  assert.deepEqual(
    list.map((s) => s.name),
    ["My Doodle", "My Doodle 2"],
  );
  assert.deepEqual([list[0].version, list[0].changed, list[0].preset], [1, false, "preset:doodle"]);
  assert.equal((await styles.latestSnapshot(library.db, copy))!.description, doodle().description);
});

test("a costume test redraws the actor in the project style and wardrobe", async (t) => {
  const s = await setup(t);
  const { env, open, library, actorId, versionId, context, engine, draw, pictures } = s;
  const character = await characters.addCharacter(open.workspace.db, "Mark", actorId);
  const jobs = () => costumeJobs(context, env.host, open.workspace, character);
  await assert.rejects(jobs(), /no master picture/);
  await draw(actorCandidateJobs(context, versionId, 4));
  const master = (await pictures())[0];
  await actors.chooseActorPicture(library.db, versionId, master.candidateId);
  await assert.rejects(jobs(), /Pick a style/);
  await projectStyle.setProjectStyle(
    open.workspace,
    library,
    (await styles.latestSnapshot(library.db, "preset:noir-comic"))!,
  );
  await assert.rejects(jobs(), /wardrobe/);
  await characters.updateCharacter(open.workspace.db, character, { wardrobe: "a yellow raincoat" });

  // The project is closed while the job waits; the job opens it again and lets go of it.
  const specs = await jobs();
  await env.host.closeWorkspace(open.path);
  await draw(Promise.resolve(specs));
  const restyled = engine.requests.at(-1)!;
  assert.deepEqual(restyled.references, [{ root: library.root, path: master.path }]);
  assert.match(restyled.prompt, /different visual style.*Noir comic.*a yellow raincoat/);

  const again = await openProject(env.host, open.path);
  const [picture] = await characters.listCostumePictures(again.workspace.db, character);
  assert.equal(picture.chosen, false);
  assert.ok(s.file(picture.path, again.path));
  assert.equal(characters.costumeContext(picture)!.restyledTo, "preset:noir-comic@1");
  await characters.approveCostume(again.workspace.db, character, picture.candidateId);
  assert.equal((await characters.listCharacters(again.workspace.db))[0].costumePath, picture.path);

  // The same look: only the wardrobe changes.
  await projectStyle.setProjectStyle(again.workspace, library, doodle());
  await draw(costumeJobs(context, env.host, again.workspace, character));
  assert.match(engine.requests.at(-1)!.prompt, /in other clothes.*a yellow raincoat/);
  assert.doesNotMatch(engine.requests.at(-1)!.prompt, /Visual style:/);

  // Another actor: the approval no longer holds; deleting the character removes its pictures.
  await characters.updateCharacter(again.workspace.db, character, { actorId: null });
  assert.equal((await characters.listCharacters(again.workspace.db))[0].costumePath, null);
  await characters.deleteCharacter(again.workspace, character);
  assert.ok(!s.file(picture.path, again.path));
});

test("uploaded shot and place pictures are badged as uploads", async (t) => {
  const { open, upload } = await setup(t);
  const place = await places.addPlace(open.workspace.db, "Stop");
  await places.addPlaceImage(open.workspace, place, upload());
  const [{ images }] = await places.listPlaces(open.workspace.db);
  const badge = await sourcesByPath(open.workspace.db);
  assert.equal(badge(images[0].path), "Uploaded");
  assert.equal(badge("assets/images/x.svg"), "Example drawing");
  await places.deletePlace(open.workspace, place);
  assert.equal((await open.workspace.db.select("SELECT * FROM image")).length, 0);
});

test("candidate details vary, and a bald head keeps no hair detail", () => {
  const round = Array.from({ length: 6 }, (_, i) => variation(i, 3, "brown hair"));
  assert.equal(new Set(round).size, 6);
  assert.doesNotMatch(variation(0, 0, "a bald man"), /hair/);
});

test("the prompts name the identity and keep clothes out of the description", () => {
  const style = { prompt: "Flat colours.", mood: "quiet", palette: "" };
  const identity = {
    age: "senior",
    gender: "male",
    body: "slim",
    height: "tall",
    face: "a grey beard",
    features: "",
    outfit: "grey",
    outfitText: "ignored while grey",
  } as const;
  const prompt = actorCandidatePrompt({
    style,
    identity,
    variation: "a wider jaw",
    references: null,
  });
  assert.equal(
    prompt,
    "A full-body casting picture of one original character: an elderly adult man, slim build, tall. " +
      "Clearly a grown adult: a mature face, full adult body proportions, long legs and a head that is small next to the body. " +
      "Full body from head to shoes, standing and facing the viewer, centred, calm neutral face. " +
      "Visual style: Flat colours. " +
      "Wearing a plain grey T-shirt, plain grey trousers and simple grey shoes. Dressed exactly as said. " +
      "The whole background is one solid, flat, very light grey colour, the same from edge to edge. " +
      "Only one character. No text, no lettering, no border. Face and body: a grey beard. " +
      "Where the description leaves it open: a wider jaw.",
  );
  assert.doesNotMatch(styleBoardPrompt(style), /Picture 1/);
});
