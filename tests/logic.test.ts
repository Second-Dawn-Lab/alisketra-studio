import assert from "node:assert/strict";
import test from "node:test";
import { notConnectedAssistant, quickActions } from "../src/data/ai/assistant.ts";
import { getAiContext } from "../src/data/ai/context.ts";
import { imageEngineFor, NO_IMAGE_ENGINE_MESSAGE } from "../src/data/engines/image.ts";
import * as episodes from "../src/data/repo/episodes.ts";
import * as board from "../src/data/repo/storyboard.ts";
import { SaveQueue } from "../src/data/saveQueue.ts";
import { createExampleProject } from "../src/data/services/example.ts";
import { openProject } from "../src/data/services/projects.ts";
import {
  addRecent,
  DEFAULT_SETTINGS,
  removeRecent,
  sanitizeSettings,
} from "../src/data/settings.ts";
import { wizardSummary } from "../src/data/wizard.ts";
import { testEnv } from "./helpers.ts";

test("the wizard summary describes what will be made", () => {
  assert.equal(
    wizardSummary({ kind: "series", platform: "reels", episodes: 10, minutes: 2 }),
    "You get 1 season with 10 episode cards, ~24 shots and ~260 narration words per episode, framed for 9:16.",
  );
  assert.match(
    wizardSummary({ kind: "reel", platform: "youtube", episodes: 10, minutes: 1 }),
    /^You get 1 reel with ~12 shots/,
  );
});

test("damaged settings fall back to defaults", () => {
  assert.deepEqual(sanitizeSettings(null), DEFAULT_SETTINGS);
  const s = sanitizeSettings({
    theme: "neon",
    writer: "codex",
    recentProjects: [{ path: "" }, { path: "/a" }, 3],
  });
  assert.equal(s.theme, "dark");
  assert.equal(s.writer, "codex");
  assert.deepEqual(
    s.recentProjects.map((r) => r.path),
    ["/a"],
  );
});

test("the recent list keeps one entry per project, newest first", () => {
  let list = addRecent([], "/p/a.alisketra", "A");
  list = addRecent(list, "/p/b.alisketra", "B");
  list = addRecent(list, "/p/a.alisketra/", "A2");
  assert.deepEqual(
    list.map((r) => r.name),
    ["A2", "B"],
  );
  assert.deepEqual(
    removeRecent(list, "/p/b.alisketra").map((r) => r.name),
    ["A2"],
  );
});

test("typing is saved after a pause; an action writes pending text first", async () => {
  const queue = new SaveQueue(5);
  const log: string[] = [];
  queue.later("story", async () => log.push("old"));
  queue.later("story", async () => log.push("new"));
  assert.equal(queue.getState(), "saving");
  assert.ok(queue.isPending("story"));
  await queue.now(async () => log.push("delete"));
  assert.deepEqual(log, ["new", "delete"]);
  assert.equal(queue.getState(), "saved");
  assert.ok(!queue.isPending("story"));
  queue.later("title", async () => log.push("title"));
  await new Promise((r) => setTimeout(r, 30));
  assert.deepEqual(log, ["new", "delete", "title"]);
});

test("flush writes at once and a failed write is tried again", async () => {
  const queue = new SaveQueue(60_000);
  let disk = "";
  let fail = true;
  queue.later("story", async () => {
    if (fail) throw new Error("disk full");
    disk = "text";
  });
  await assert.rejects(queue.flush(), /disk full/);
  assert.equal(queue.getState(), "error");
  assert.ok(queue.isPending("story"));
  fail = false;
  await queue.flush();
  assert.equal(disk, "text");
  assert.equal(queue.getState(), "saved");
});

test("leaving without saving drops the failed writes", async () => {
  const queue = new SaveQueue(60_000);
  queue.later("story", async () => Promise.reject(new Error("folder gone")));
  await assert.rejects(queue.flush(), /folder gone/);
  queue.discard();
  assert.equal(queue.getState(), "saved");
  assert.ok(!queue.isPending("story"));
  await queue.flush();
});

test("a failed action reports the error to its caller", async () => {
  const queue = new SaveQueue(1);
  await assert.rejects(
    queue.now(async () => Promise.reject(new Error("locked"))),
    /locked/,
  );
  assert.equal(queue.getState(), "error");
  await queue.now(async () => 1);
  assert.equal(queue.getState(), "saved");
});

test("the AI context follows the screen", async (t) => {
  const { host, projects } = testEnv(t);
  const open = await openProject(host, await createExampleProject(host, projects));
  const sources = { project: open.workspace.db, library: open.library.db };
  const third = (await episodes.listEpisodes(open.workspace.db))[2];
  const script = await getAiContext(
    { screen: "episode", episodeId: third.id, tab: "script" },
    sources,
  );
  assert.equal(script.label, "Ep 3 › Script");
  const names = script.sections.map((s) => s.name);
  for (const name of ["season story", "episode story", "script", "story bible"])
    assert.ok(names.includes(name), name);
  // A fact that only starts in episode 4 is not given to episode 3.
  assert.ok(!script.sections.find((s) => s.name === "story bible")!.text.includes("scarf"));

  const shots = (await board.listScenes(open.workspace.db, third.id)).flatMap((s) => s.shots);
  const shot = await getAiContext(
    { screen: "episode", episodeId: third.id, tab: "storyboard", shotId: shots[4].id },
    sources,
  );
  assert.equal(shot.label, "Ep 3 › Shot 5");
  assert.match(shot.sections.find((s) => s.name === "this shot")!.text, /streetlamp hummed/);

  const bible = await getAiContext({ screen: "bible" }, sources);
  assert.ok(bible.sections.find((s) => s.name === "story bible")!.text.includes("scarf"));
});

test("the stand-ins say that nothing is connected", async () => {
  const reply = await notConnectedAssistant.send({
    message: "hi",
    model: "claude",
    context: { label: "", sections: [] },
  });
  assert.equal(reply.text, "AI not connected yet");
  const result = await imageEngineFor("comfy").generate({} as never);
  assert.deepEqual(result, { ok: false, message: NO_IMAGE_ENGINE_MESSAGE });
  for (const tab of ["story", "script", "storyboard", "voice", "preview"] as const) {
    const n = quickActions({ screen: "episode", episodeId: "x", tab }).length;
    assert.ok(n >= 2 && n <= 3);
  }
});
