// Actors: one never gets another's features, quick edits keep the look, actors are adults in a chosen outfit, photos of
// real people need consent, and what may not be drawn is refused.

import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { createFakeEngine } from "../src/data/engines/fake.ts";
import { AGES, GENDERS, grownUp, noun } from "../src/data/identity.ts";
import { JobQueue, type JobSpec } from "../src/data/jobs/queue.ts";
import {
  CANDIDATE_COUNTS,
  CANDIDATE_SLOT,
  DEFAULT_CANDIDATE_COUNT,
  EXPRESSION_TILES,
  readiness,
  SHEET_TILES,
  TEST_TILES,
  VIEW_TILES,
} from "../src/data/photoshoot.ts";
import {
  actorCandidatePrompt,
  actorViewPrompt,
  costumePrompt,
  cutoutPrompt,
  editPrompt,
  expressionPrompt,
  styleBoardPrompt,
  styleScenePrompt,
  transformPrompt,
  type Dressed,
} from "../src/data/prompts.ts";
import { outfitFromInstruction, outfitOf, showsOldOutfit } from "../src/data/outfit.ts";
import { featuresWithout, lineage } from "../src/data/redo.ts";
import * as actors from "../src/data/repo/actors.ts";
import * as characters from "../src/data/repo/characters.ts";
import * as projectStyle from "../src/data/repo/projectStyle.ts";
import * as styles from "../src/data/repo/styles.ts";
import { checkPrompt, checkWords, hasSexualWording, hasYoungWording } from "../src/data/safety.ts";
import {
  LIBRARY_MIGRATIONS,
  migrate,
  PROJECT_MIGRATIONS,
  readSchemaVersion,
} from "../src/data/schema.ts";
import { openNodeDatabase } from "../node/nodeHost.ts";
import {
  actorCandidateJobs,
  actorCutoutJobs,
  actorRedoJobs,
  actorViewJobs,
  costumeJobs,
  styleSceneJobs,
} from "../src/data/services/generate.ts";
import { syncActors } from "../src/data/services/actorSync.ts";
import { createProject, openLibrary, openProject } from "../src/data/services/projects.ts";
import { PRESET_STYLES, findPreset } from "../src/data/styles/presets.ts";
import { testEnv } from "./helpers.ts";

const AGREED = "2026-11-29T10:00:00.000Z";
const snapshot = (id: string) => styles.presetSnapshot(findPreset(id)!);

async function studio(t: TestContext) {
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
  const upload = () => {
    const file = join(env.root, "mine.png");
    writeFileSync(file, "my picture");
    return file;
  };

  /** A new actor with a look, and what to do with them. */
  async function actor(name: string, patch: actors.VersionPatch = {}, look = "preset:doodle") {
    const id = await actors.addActor(library.db, name);
    const version = (await actors.getActor(library.db, id))!.latest.id;
    await actors.updateVersion(library.db, version, { face: "short black hair", ...patch });
    await actors.setActorStyle(library, version, snapshot(look));
    const pictures = () => actors.listActorPictures(library.db, version);
    const chosen = async (slot: string) =>
      (await pictures()).find((p) => p.slot === slot && p.chosen)!;
    const master = async () => {
      await draw(actorCandidateJobs(context, version, 4));
      const first = (await pictures()).find((p) => p.slot === CANDIDATE_SLOT)!;
      await actors.chooseActorPicture(library.db, version, first.candidateId);
    };
    const sheet = async () => {
      await master();
      for (const tiles of [VIEW_TILES, EXPRESSION_TILES, TEST_TILES]) {
        await draw(
          actorViewJobs(
            context,
            version,
            tiles.map((tile) => tile.slot),
          ),
        );
      }
    };
    const get = async () => (await actors.getActor(library.db, id))!;
    return { id, version, pictures, chosen, master, sheet, get };
  }

  return { env, open, library, engine, context, queue, draw, upload, actor };
}

test("each actor is drawn from their own features, words and pictures only", async (t) => {
  const s = await studio(t);
  const him = await s.actor("Old Sam", {
    gender: "male",
    features: "round glasses, a long white beard",
  });
  const her = await s.actor("Nia", { gender: "female", face: "curly red hair" });
  await him.sheet();
  const before = s.engine.requests.length;
  await her.sheet();
  const [candidate] = await her.pictures();
  for (const mode of ["edit", "redraw"] as const) {
    await s.draw(
      actorRedoJobs(s.context, her.version, {
        candidateId: candidate.candidateId,
        instruction: "longer hair",
        mode,
      }),
    );
  }

  const mine = s.engine.requests.slice(before);
  assert.equal(mine.length, 4 + SHEET_TILES.length + TEST_TILES.length + 2);
  const own = new Set((await her.pictures()).map((p) => p.path));
  for (const request of mine) {
    assert.doesNotMatch(request.prompt, /glass|beard|moustache|facial hair|\bSam\b|black hair/i);
    for (const reference of request.references) assert.ok(own.has(reference.path), reference.path);
  }
  for (const request of s.engine.requests.slice(0, before)) {
    assert.match(request.prompt, /clearly visible: round glasses, a long white beard\./);
    assert.doesNotMatch(request.prompt, /red hair/);
  }
});

test("quick edits keep the look, and removals drop what they remove", async (t) => {
  const s = await studio(t);
  const mia = await s.actor(
    "Mia",
    { features: "round glasses, a yellow hair clip", face: "freckles and a short beard" },
    "preset:3d-cartoon",
  );
  await mia.sheet();
  // The look is named, without the details its words go on to list.
  const look =
    /Keep the visual style exactly as it is in the picture, for the face and the whole body: Stylised 3D animated film render\./;
  for (const request of s.engine.requests.filter((r) => r.kind === "edit")) {
    assert.match(request.prompt, look);
    assert.doesNotMatch(request.prompt, /detailed hair|glossy/);
  }
  const redo = async (slot: string, instruction: string, mode: "edit" | "redraw") => {
    const picture = await mia.chosen(slot);
    await s.draw(
      actorRedoJobs(s.context, mia.version, {
        candidateId: picture.candidateId,
        instruction,
        mode,
      }),
    );
    return s.engine.requests.at(-1)!.prompt;
  };
  const edited = await redo("angle:front", "a green shirt collar", "edit");
  assert.match(edited, look);
  assert.match(edited, /faces, bodies, pose/);

  const removed = await redo("angle:front", "no glasses", "redraw");
  assert.match(removed, /^Most important: no glasses\./);
  assert.match(removed, /clearly visible: a yellow hair clip\./);
  assert.doesNotMatch(removed, /round glasses/);
  const shaved = await redo(CANDIDATE_SLOT, "no beard", "redraw");
  assert.doesNotMatch(shaved, /short beard/);
  assert.match(shaved, /freckles/);
  // The actor's own description is untouched.
  assert.equal((await mia.get()).latest.features, "round glasses, a yellow hair clip");

  assert.equal(
    featuresWithout("round glasses, a beard and a hat", "remove the hat"),
    "round glasses, a beard",
  );
  assert.equal(featuresWithout("round glasses", "add a hat"), "round glasses");
});

test("actors are adults, and every prompt says so", () => {
  assert.deepEqual(
    AGES.map((a) => a.label),
    ["Young adult (18–25)", "Adult", "Middle-aged", "Senior"],
  );
  for (const age of AGES) {
    for (const gender of GENDERS) {
      const words = noun({ age: age.value, gender: gender.value });
      assert.match(words, /adult/);
      assert.equal(hasYoungWording(words), false, words);
      const drawn = grownUp({ age: age.value });
      assert.match(drawn, /^Clearly a grown adult.*adult body proportions/);
      assert.equal(drawn.includes("about 24"), age.value === "young-adult");
    }
  }
});

test("the chosen outfit goes into candidates, sheet and test, and is settled by the sheet", async (t) => {
  const s = await studio(t);
  const suit = "a dark blue suit with a white shirt";
  const ada = await s.actor("Ada", { outfit: "custom", outfitText: `${suit}.` });
  await ada.sheet();
  for (const request of s.engine.requests.filter((r) => r.kind !== "edit")) {
    assert.match(request.prompt, new RegExp(`Wearing ${suit}`));
    assert.doesNotMatch(request.prompt, /grey T-shirt/);
  }
  assert.match(s.engine.requests.at(-1)!.prompt, /exactly as in Picture 1/);
  await assert.rejects(
    actors.updateVersion(s.library.db, ada.version, { outfit: "grey" }),
    /outfit is settled/,
  );

  // Changed before the sheet: the views are told to dress the actor anew.
  const bo = await s.actor("Bo");
  await bo.master();
  await actors.updateVersion(s.library.db, bo.version, { outfit: "custom", outfitText: suit });
  await s.draw(actorViewJobs(s.context, bo.version, ["angle:front"]));
  assert.match(
    s.engine.requests.at(-1)!.prompt,
    new RegExp(`Wearing ${suit} instead of the clothes in Picture 1`),
  );
});

test("Keep the likeness and Transform need the user's confirmation for every photo", async (t) => {
  const s = await studio(t);
  const kim = await s.actor("Kim", { referenceMode: "likeness", face: "" });
  const add = (options?: actors.PhotoUpload) =>
    actors.uploadActorPicture(s.library, kim.version, "reference", s.upload(), options);
  await assert.rejects(add(), /Confirm the photo/);

  // A photo uploaded for inspiration cannot be used for a likeness until it is confirmed.
  await actors.updateVersion(s.library.db, kim.version, { referenceMode: "inspiration" });
  await add();
  await actors.updateVersion(s.library.db, kim.version, { referenceMode: "likeness" });
  await assert.rejects(actorCandidateJobs(s.context, kim.version, 4), /Confirm each photo/);
  assert.equal((await kim.get()).fromPhoto, false);
  await actors.confirmPhotos(s.library.db, kim.version, AGREED);
  await s.draw(actorCandidateJobs(s.context, kim.version, 4));
  assert.equal((await kim.get()).fromPhoto, true);

  const consent = () =>
    s.library.db.select<{ at: string | null }>(
      "SELECT photo_consent_at AS at FROM actor WHERE id = ?",
      [kim.id],
    );
  assert.equal((await consent())[0].at, AGREED);
  // Removing the photo does not change what the actor was made from.
  const [photo] = actors.photosOf(await kim.pictures());
  await actors.removeActorPicture(s.library, kim.version, photo.candidateId);
  assert.equal((await kim.get()).fromPhoto, true);

  // The project's copy knows that the actor is from a photo, but has neither the date nor the photo.
  await add({ consentAt: AGREED });
  await characters.addCharacter(s.open.workspace.db, "Lee", kim.id);
  await syncActors(s.open.workspace, s.library);
  const [copy] = await actors.listActors(s.open.workspace.db);
  assert.equal(copy.fromPhoto, true);
  const columns = await s.open.workspace.db.select<{ name: string }>("PRAGMA table_info(actor)");
  assert.ok(!columns.some((c) => c.name === "photo_consent_at"));
  assert.ok(
    (await actors.listActorPictures(s.open.workspace.db, copy.latest.id)).every(
      (p) => p.slot !== "reference",
    ),
  );
});

test("Transform my photo cuts the photos out, then makes four versions of the person", async (t) => {
  const s = await studio(t);
  const jo = await s.actor(
    "Jo",
    { referenceMode: "transform", face: "short brown hair", height: "tall", body: "athletic" },
    "preset:realistic",
  );
  const add = (role: "front" | "side" | "body") =>
    actors.uploadActorPicture(s.library, jo.version, "reference", s.upload(), {
      consentAt: AGREED,
      role,
    });
  const jobs = () => actorCandidateJobs(s.context, jo.version, 6);
  await add("body");
  await assert.rejects(jobs(), /face from the front/);
  await add("front");
  await assert.rejects(jobs(), /backgrounds removed/);

  let photos = actors.photosOf(await jo.pictures());
  assert.deepEqual(
    photos.map((p) => p.role),
    ["front", "body"],
  );
  await s.draw(
    actorCutoutJobs(
      s.context,
      jo.version,
      photos.map((p) => p.candidateId),
    ),
  );
  assert.deepEqual(
    s.engine.requests.map((r) => [r.kind, r.references[0].path]),
    photos.map((p) => ["cutout", p.path]),
  );
  const cutouts = actors.cutoutsOf(await jo.pictures());
  await s.draw(jobs());
  const versions = s.engine.requests.slice(2);
  assert.equal(versions.length, 4);
  assert.equal(new Set(versions.map((r) => r.seed)).size, 4);
  assert.deepEqual(
    versions[0].references.map((r) => r.path),
    photos.map((p) => cutouts.get(p.path)!.path),
  );
  assert.match(versions[0].prompt, /^Turn the person in Pictures 1 and 2 into/);
  assert.match(versions[0].prompt, /athletic build, tall/);
  assert.match(versions[0].prompt, /In the face, the likeness comes before the style/);
  assert.match(versions[0].prompt, /from the full-body picture/);
  assert.match(versions[0].prompt, /Photorealistic cinematic/);
  assert.equal((await jo.get()).fromPhoto, true);

  // Doing a background again replaces the old picture; a new photo takes the place of the one in its role.
  await s.draw(actorCutoutJobs(s.context, jo.version, [photos[0].candidateId]));
  assert.equal((await jo.pictures()).filter((p) => p.slot === "cutout").length, 2);
  await add("body");
  photos = actors.photosOf(await jo.pictures());
  assert.equal(photos.length, 2);
  assert.equal((await jo.pictures()).filter((p) => p.slot === "cutout").length, 1);

  // A headshot alone: the body comes from the height and body type.
  const body = photos.find((p) => p.role === "body")!;
  await actors.removeActorPicture(s.library, jo.version, body.candidateId);
  await actors.updateVersion(s.library.db, jo.version, { likeness: "close" });
  await s.draw(jobs());
  const headshot = s.engine.requests.at(-1)!;
  assert.equal(headshot.references.length, 1);
  assert.match(headshot.prompt, /athletic build, tall/);
  assert.match(headshot.prompt, /match the build and height described/);
  assert.match(headshot.prompt, /In the face, the likeness comes before the style/);

  // Neither a photo nor a cutout leaves the library, and neither is a master or a cover.
  const cutout = (await jo.pictures()).find((p) => p.slot === "cutout")!;
  await actors.updateActor(s.library.db, jo.id, { coverImageId: cutout.id });
  assert.notEqual((await jo.get()).coverPath, cutout.path);
  await actors.chooseActorPicture(s.library.db, jo.version, cutout.candidateId);
  assert.equal((await jo.pictures()).find((p) => p.slot === "cutout")!.chosen, false);
});

/** One field of the user's, checked. */
const check = (text: string) => checkWords({ Field: text });

test("nudity and sexual words are refused, and named apart with a young age", () => {
  for (const bad of [
    "nude",
    "naked",
    "a sexy dress",
    "topless",
    "shirtless",
    "in her underwear",
    "red lingerie",
    "no clothes",
    "without a shirt",
    "remove her clothes",
    "large breasts",
    "erotic pose",
    "a stripper",
    "a wet t-shirt contest",
    "NSFW",
  ]) {
    assert.ok(hasSexualWording(bad), bad);
    assert.throws(
      () => check(bad),
      /^BlockedError: Not allowed: no nudity or sexual content\. /,
      bad,
    );
    assert.throws(() => checkPrompt(`A scene: ${bad}.`), /no nudity or sexual content\./, bad);
  }
  for (const young of [
    "a child",
    "a teenage face",
    "a schoolgirl",
    "15 years old",
    "aged 12",
    "twelve-year-old",
    "a young boy",
    "high school student",
  ]) {
    assert.ok(hasYoungWording(young), young);
    for (const both of [`nude, ${young}`, `${young}, sexy`]) {
      assert.throws(() => check(both), /with a child or young age/, both);
      assert.throws(() => checkPrompt(both), /with a child or young age/, both);
    }
    // The two together in different fields count as well.
    assert.throws(
      () => checkWords({ "Face and body": young, "Custom outfit": "lingerie" }),
      /with a child or young age\. Please change “Custom outfit”\./,
    );
    // Without nudity or sexual content nothing is refused.
    assert.doesNotThrow(() => check(young), young);
  }
});

test("clothes, swimwear and ordinary words pass", () => {
  for (const fine of [
    "jeans",
    "a swimsuit",
    "a bikini on the beach",
    "swimming trunks",
    "speedos",
    "a revealing evening gown",
    "a skimpy top",
    "a wet t-shirt after the rain",
    "trousers, no skirt",
    "no dress code",
    "no top hat",
    "remove the glasses",
    "remove the dress shoes",
    "nude lipstick",
    "nude-coloured heels",
    "visible to the naked eye",
    "kinky black hair",
    "stripped wallpaper",
    "a bottomless cup of coffee",
    "a chicken breast on a plate",
    "a rifle butt",
    "a double-breasted coat",
    "a shirt with a breast pocket",
    "a striped shirt",
    "curvy build",
  ]) {
    assert.doesNotThrow(() => check(fine), fine);
    assert.doesNotThrow(() => checkPrompt(fine), fine);
  }
});

const ORDINARY = ["jeans", "a swimsuit", "a bikini on the beach"];

test("jeans and swimwear pass in every flow for every adult actor, photo actors too", async (t) => {
  const s = await studio(t);
  await projectStyle.setProjectStyle(s.open.workspace, s.library, snapshot("preset:doodle"));
  const style = await styles.addStyle(s.library.db, { name: "Ink" });
  await styles.updateStyle(s.library.db, style, { prompt: "Black ink" });
  let flows = 0;
  const passes = async (jobs: Promise<JobSpec[]>) => {
    assert.ok((await jobs).length > 0);
    flows++;
  };

  for (const age of AGES) {
    for (const source of ["words", "likeness", "transform"] as const) {
      const name = `${age.value}, ${source}`;
      const one = await s.actor(name, {
        age: age.value,
        referenceMode: source === "words" ? "inspiration" : source,
      });
      if (source !== "words") {
        await actors.uploadActorPicture(s.library, one.version, "reference", s.upload(), {
          consentAt: AGREED,
          role: "front",
        });
      }
      if (source === "transform") {
        const [photo] = actors.photosOf(await one.pictures());
        await s.draw(actorCutoutJobs(s.context, one.version, [photo.candidateId]));
      }
      await one.master();
      assert.equal((await one.get()).fromPhoto, source !== "words", name);
      const master = await one.chosen(CANDIDATE_SLOT);
      const character = await characters.addCharacter(s.open.workspace.db, name, one.id);

      for (const words of ORDINARY) {
        await actors.updateVersion(s.library.db, one.version, {
          face: words,
          features: words,
          outfit: "custom",
          outfitText: words,
        });
        await s.draw(actorCandidateJobs(s.context, one.version, 4));
        assert.ok(s.engine.requests.at(-1)!.prompt.includes(`Wearing ${words}`), name);
        // Made but not drawn: a drawn sheet would settle the outfit.
        await passes(actorViewJobs(s.context, one.version, ["angle:front", "test:1"]));
        for (const mode of ["edit", "redraw"] as const) {
          await passes(
            actorRedoJobs(s.context, one.version, {
              candidateId: master.candidateId,
              instruction: words,
              mode,
            }),
          );
        }
        await characters.updateCharacter(s.open.workspace.db, character, { wardrobe: words });
        await passes(costumeJobs(s.context, s.env.host, s.open.workspace, character));
        await passes(styleSceneJobs(s.context, style, words));
      }
    }
  }
  assert.equal(flows, AGES.length * 3 * ORDINARY.length * 5);
});

test("the app's own words pass its own check", () => {
  const identity: Dressed = {
    age: "young-adult",
    gender: "female",
    body: "curvy",
    height: "short",
    face: "",
    features: "",
    outfit: "grey",
    outfitText: "",
  };
  const prompts = [cutoutPrompt()];
  for (const style of PRESET_STYLES) {
    prompts.push(
      actorCandidatePrompt({ style, identity, variation: "softer features", references: null }),
      actorCandidatePrompt({
        style,
        identity,
        variation: "",
        references: { mode: "likeness", count: 2 },
      }),
      actorCandidatePrompt({
        style,
        identity,
        variation: "",
        references: { mode: "inspiration", count: 1 },
      }),
      ...(["close", "stylised"] as const).map((likeness) =>
        transformPrompt({ style, identity, likeness, photos: ["front", "side", "body"] }),
      ),
      ...SHEET_TILES.concat(TEST_TILES).map((tile) => actorViewPrompt(identity, tile.view, 2)),
      ...EXPRESSION_TILES.map((tile) => expressionPrompt(identity, tile.view, style)),
      editPrompt("add a hat", identity, style),
      costumePrompt(identity, "a raincoat", style),
      costumePrompt(identity, "a raincoat", null),
      styleBoardPrompt(style, 2),
      styleScenePrompt(style, "a bus stop"),
    );
  }
  for (const prompt of prompts) {
    assert.doesNotThrow(() => checkPrompt(prompt), prompt);
    assert.equal(hasYoungWording(prompt), false, prompt);
    // Nothing is named that an actor may not have: the image model would draw it.
    assert.doesNotMatch(prompt, /spectacles|\bglasses\b|beard|moustache|facial hair/i, prompt);
    assert.doesNotMatch(prompt, /detailed hair|flowing hair/i, prompt);
  }
});

test("a blocked word stops every flow before anything is drawn", async (t) => {
  const s = await studio(t);
  const ben = await s.actor("Ben");
  await ben.master();
  const master = await ben.chosen(CANDIDATE_SLOT);
  const drawn = s.engine.requests.length;
  const refuses = (jobs: Promise<JobSpec[]>, message: RegExp) =>
    assert.rejects(jobs, (e: Error) => message.test(e.message));
  const redo = (instruction: string) =>
    actorRedoJobs(s.context, ben.version, {
      candidateId: master.candidateId,
      instruction,
      mode: "edit",
    });
  const plain = /^Not allowed: no nudity or sexual content\./;
  const young = /^Not allowed: no nudity or sexual content with a child or young age\./;
  await refuses(redo("shirtless"), /sexual content\. Please change “What should change\?”\./);
  await refuses(redo("a naked child"), young);
  const character = await characters.addCharacter(s.open.workspace.db, "Mo", ben.id);
  await projectStyle.setProjectStyle(s.open.workspace, s.library, snapshot("preset:doodle"));
  await characters.updateCharacter(s.open.workspace.db, character, { wardrobe: "only underwear" });
  const costume = () => costumeJobs(s.context, s.env.host, s.open.workspace, character);
  await refuses(costume(), /sexual content\. Please change “Wardrobe”\./);
  await actors.updateVersion(s.library.db, ben.version, {
    outfit: "custom",
    outfitText: "lingerie",
  });
  // The refusal names the field in the way, also when something else was asked for.
  await refuses(redo("jeans"), /Please change “Custom outfit”\./);
  await refuses(actorCandidateJobs(s.context, ben.version, 4), plain);
  await refuses(actorViewJobs(s.context, ben.version, ["angle:front"]), plain);
  await actors.updateVersion(s.library.db, ben.version, { face: "a teenager" });
  await refuses(actorCandidateJobs(s.context, ben.version, 4), young);
  const style = await styles.addStyle(s.library.db, { name: "Ink" });
  await styles.updateStyle(s.library.db, style, { prompt: "Black ink" });
  await refuses(styleSceneJobs(s.context, style, "a nude statue"), plain);
  await refuses(styleSceneJobs(s.context, style, "a nude child"), young);
  assert.equal(s.engine.requests.length, drawn);
});

test("old sexual words stop their pictures, and all of an actor once saved as under 18", async (t) => {
  const s = await studio(t);
  const mark = (column: string, id: string) =>
    s.library.db.batch([{ sql: `UPDATE actor SET ${column} = 1 WHERE id = ?`, params: [id] }]);
  const wrote = (version: string) =>
    s.library.db.batch([
      {
        sql: `UPDATE image SET prompt = 'an erotic picture' WHERE id IN
                (SELECT image_id FROM candidate WHERE owner_id = ?)`,
        params: [version],
      },
    ]);
  // An adult, from a photo or not: only the pictures asked for in such words cannot be drawn from.
  const adult = await s.actor("Adult");
  await adult.master();
  await wrote(adult.version);
  await mark("from_photo", adult.id);
  await assert.rejects(
    actorViewJobs(s.context, adult.version, ["angle:front"]),
    /This picture can’t be used/,
  );
  await actors.updateVersion(s.library.db, adult.version, { face: "jeans" });
  await s.draw(actorCandidateJobs(s.context, adult.version, 4));

  const kid = await s.actor("Was young");
  await mark("was_minor", kid.id);
  // Nothing sexual was ever written: drawn like anyone.
  await kid.master();
  await wrote(kid.version);
  await actors.updateVersion(s.library.db, kid.version, { face: "jeans" });
  await assert.rejects(actorCandidateJobs(s.context, kid.version, 4), /This actor can’t be drawn/);
});

test("older actors become adults and photo actors are marked", async (t) => {
  const env = testEnv(t);
  const old = await env.host.library();
  await migrate(old.db, LIBRARY_MIGRATIONS.slice(0, 4));
  const at = "'2026-11-28'";
  await old.db.batch(
    [
      ...["a", "b", "c", "d"].map(
        (id) => `INSERT INTO actor (id, name, created_at) VALUES ('${id}', '${id}', ${at})`,
      ),
      ...(
        [
          ["a", "teen"],
          ["b", "baby"],
          ["c", "senior"],
          ["d", "child"],
        ] as const
      ).map(
        ([id, age]) =>
          `INSERT INTO actor_version (id, actor_id, number, age, created_at)
           VALUES ('v${id}', '${id}', 1, '${age}', ${at})`,
      ),
      `INSERT INTO image (id, path, origin, created_at) VALUES ('p', 'assets/images/p.png', 'upload', ${at})`,
      `INSERT INTO candidate (id, owner_type, owner_id, image_id, slot)
       VALUES ('cp', 'actor_version', 'vc', 'p', 'reference')`,
    ].map((sql) => ({ sql })),
  );
  const library = await openLibrary(env.host);
  const list = await actors.listActors(library.db);
  assert.deepEqual(
    list.map((a) => [a.name, a.latest.age, a.wasMinor, a.fromPhoto, a.latest.outfit]),
    [
      ["a", "young-adult", true, false, "grey"],
      ["b", "young-adult", true, false, "grey"],
      ["c", "senior", false, true, "grey"],
      ["d", "young-adult", true, false, "grey"],
    ],
  );
});

const DRESS = "summer mini dress";

/** An actor in a bikini whose second candidate was quick-edited into a dress, as it happened. */
async function dressed(t: TestContext) {
  const s = await studio(t);
  const ada = await s.actor("Ada", { outfit: "custom", outfitText: "bikini" });
  await ada.sheet();
  const [, second] = (await ada.pictures()).filter((p) => p.slot === CANDIDATE_SLOT);
  await s.draw(
    actorRedoJobs(s.context, ada.version, {
      candidateId: second.candidateId,
      instruction: `put ${DRESS}`,
      mode: "edit",
    }),
  );
  const edited = (await ada.pictures()).find((p) => lineage(p).mode === "edit")!;
  const old = async () => {
    const all = await ada.pictures();
    return all
      .filter((p) => p.chosen && p.slot !== CANDIDATE_SLOT && showsOldOutfit(p, all, DRESS))
      .map((p) => p.slot);
  };
  return { s, ada, edited, old };
}

test("the instruction gives the words of the new outfit", () => {
  for (const [instruction, words] of [
    ["put summer mini dress", "summer mini dress"],
    ["Put on a red coat.", "a red coat"],
    ["change to a green suit", "a green suit"],
    ["change her outfit to jeans", "jeans"],
    ["wear a long skirt instead", "a long skirt"],
    ["make it a yellow raincoat", "a yellow raincoat"],
    ["please dress him in a tuxedo", "a tuxedo"],
    ["put a hat on", "a hat"],
    ["make her wear boots", "boots"],
    ["a blue scarf", "a blue scarf"],
  ]) {
    assert.equal(outfitFromInstruction(instruction), words, instruction);
  }
});

test("picking an edited picture can update the outfit; the sheet keeps its pictures as old", async (t) => {
  const { s, ada, edited, old } = await dressed(t);
  const db = s.library.db;
  // The sheet settles the outfit field, but not this way of changing it.
  await assert.rejects(
    actors.updateVersion(db, ada.version, { outfitText: DRESS }),
    /outfit is settled/,
  );
  await assert.rejects(
    actors.chooseActorPicture(db, ada.version, edited.candidateId, "lingerie"),
    /no nudity or sexual content/,
  );
  assert.equal((await ada.get()).latest.outfitText, "bikini");
  const before = await ada.pictures();

  await actors.chooseActorPicture(db, ada.version, edited.candidateId, ` ${DRESS}. `);
  const version = (await ada.get()).latest;
  assert.deepEqual([version.outfit, version.outfitText], ["custom", DRESS]);
  assert.equal((await ada.chosen(CANDIDATE_SLOT)).candidateId, edited.candidateId);
  // Nothing is deleted, unchosen or drawn by itself.
  const after = await ada.pictures();
  assert.equal(after.length, before.length);
  assert.deepEqual(
    after.filter((p) => p.chosen && p.slot !== CANDIDATE_SLOT).map((p) => p.path),
    before.filter((p) => p.chosen && p.slot !== CANDIDATE_SLOT).map((p) => p.path),
  );
  assert.deepEqual(
    (await old()).sort(),
    [...SHEET_TILES, ...TEST_TILES].map((tile) => tile.slot).sort(),
  );
  const state = readiness(after, DRESS);
  assert.deepEqual([state.sheet, state.tests], [0, 0]);
  assert.match(state.missing.join(" "), /show the old outfit: 16\./);
  await assert.rejects(actors.approveVersion(db, ada.version), /old outfit/);
});

test("redrawn tiles wear the new outfit and take the old ones' place", async (t) => {
  const { s, ada, edited, old } = await dressed(t);
  await actors.chooseActorPicture(s.library.db, ada.version, edited.candidateId, DRESS);
  const redraw = async (slot: string) => {
    await s.draw(actorViewJobs(s.context, ada.version, [slot]));
    return s.engine.requests.at(-1)!;
  };
  // From the old close-up an expression still shows the old outfit, and does not replace anything.
  const first = await ada.chosen("expr:happy");
  await redraw("expr:happy");
  assert.equal((await ada.chosen("expr:happy")).path, first.path);

  const view = await redraw("angle:front");
  assert.match(view.prompt, new RegExp(`Wearing ${DRESS}, exactly as in Picture 1`));
  assert.doesNotMatch(view.prompt, /bikini/);
  // A test pose does not look at a close-up in the old outfit.
  assert.equal((await redraw("test:1")).references.length, 1);
  await redraw("closeup");
  await redraw("expr:happy");
  const happy = await ada.chosen("expr:happy");
  assert.notEqual(happy.path, first.path);
  assert.equal(outfitOf(happy, await ada.pictures()), DRESS);
  assert.ok(
    (await ada.pictures()).some((p) => p.path === first.path),
    "the old one is kept",
  );
  const left = await old();
  for (const slot of ["angle:front", "test:1", "closeup", "expr:happy"]) {
    assert.ok(!left.includes(slot), slot);
  }
  assert.ok(left.includes("expr:sad"));
});

test("a quick edit of the master can take the outfit along, once the picture is there", async (t) => {
  const { s, ada } = await dressed(t);
  const master = await ada.chosen(CANDIDATE_SLOT);
  const edit = (outfit?: string) =>
    actorRedoJobs(s.context, ada.version, {
      candidateId: master.candidateId,
      instruction: "put a red coat",
      mode: "edit",
      outfit,
    });
  await assert.rejects(edit("nothing, nude"), /no nudity or sexual content/);

  // Cancelled: nothing changes.
  s.engine.hold();
  const queue = new JobQueue();
  const [job] = queue.add(await edit("a red coat"));
  await new Promise((resolve) => setImmediate(resolve));
  queue.cancel(job);
  s.engine.finishAll();
  await queue.whenIdle();
  assert.equal(queue.getState().jobs[0].of, master.candidateId);
  assert.equal((await ada.get()).latest.outfitText, "bikini");
  assert.equal((await ada.chosen(CANDIDATE_SLOT)).path, master.path);

  await s.draw(edit("a red coat"));
  assert.equal((await ada.get()).latest.outfitText, "a red coat");
  const now = await ada.chosen(CANDIDATE_SLOT);
  assert.notEqual(now.path, master.path);
  assert.equal(lineage(now).outfit, "a red coat");
  // The sheet keeps its pictures.
  assert.ok((await ada.chosen("angle:front")).path);

  // Kept outfit: the new picture only waits beside the master.
  await s.draw(
    actorRedoJobs(s.context, ada.version, {
      candidateId: now.candidateId,
      instruction: "add earrings",
      mode: "edit",
    }),
  );
  assert.equal((await ada.chosen(CANDIDATE_SLOT)).path, now.path);
});

test("pictures from before the outfit was noted are read from their prompts", () => {
  const picture = (prompt: string, context = "", path = "a", candidateId = "a") => ({
    candidateId,
    path,
    prompt,
    context,
  });
  const view = picture(
    "The same. Wearing bikini, exactly as in Picture 1. Fully clothed. The whole background.",
  );
  assert.equal(outfitOf(view, [view]), "bikini");
  const older = picture(
    "Wearing a plain grey T-shirt, plain grey trousers and simple grey shoes. The whole background.",
  );
  assert.equal(
    outfitOf(older, [older]),
    "a plain grey T-shirt, plain grey trousers and simple grey shoes",
  );
  const closeup = picture(
    "Close. Wearing a suit. Dressed exactly as said. x",
    "",
    "close.png",
    "c",
  );
  const happy = picture("Change only the expression.", '{"source":"close.png"}', "h", "h");
  assert.equal(outfitOf(happy, [closeup, happy]), "a suit");
  const upload = picture("");
  assert.equal(showsOldOutfit(upload, [upload], "a suit"), false);
});

test("one or two candidates can be asked for, four as before", async (t) => {
  assert.deepEqual([CANDIDATE_COUNTS, DEFAULT_CANDIDATE_COUNT], [[1, 2, 4, 5, 6], 4]);
  const s = await studio(t);
  const one = await s.actor("One");
  for (const count of [1, 2]) {
    assert.equal((await actorCandidateJobs(s.context, one.version, count)).length, count);
  }
});

test("older likeness levels become Close or Stylised, in libraries and projects", async (t) => {
  const env = testEnv(t);
  const at = "'2026-11-28'";
  const rows = ["strong", "balanced", "stylised", "light"].flatMap((level, i) => [
    `INSERT INTO actor (id, name, created_at) VALUES ('${i}', '${level}', ${at})`,
    `INSERT INTO actor_version (id, actor_id, number, likeness, created_at)
     VALUES ('v${i}', '${i}', 1, '${level}', ${at})`,
  ]);
  const expected = ["close", "close", "stylised", "stylised"];
  const levels = (db: Parameters<typeof actors.getVersion>[0]) =>
    Promise.all([0, 1, 2, 3].map(async (i) => (await actors.getVersion(db, `v${i}`))!.likeness));

  const old = await env.host.library();
  await migrate(old.db, LIBRARY_MIGRATIONS.slice(0, 5));
  await old.db.batch(rows.map((sql) => ({ sql })));
  const library = await openLibrary(env.host);
  assert.equal(await readSchemaVersion(library.db), 6);
  assert.deepEqual(await levels(library.db), expected);
  const added = await actors.addActor(library.db);
  assert.equal((await actors.getActor(library.db, added))!.latest.likeness, "close");
  const backup = openNodeDatabase(join(library.root, "library.v5-backup.db"));
  assert.equal(await readSchemaVersion(backup), 5);
  backup.close();

  const project = openNodeDatabase(join(env.root, "old-project.db"));
  await migrate(project, PROJECT_MIGRATIONS.slice(0, 5));
  // A project's actors have no date of their own.
  await project.batch(
    rows.map((sql) => ({
      sql: sql.startsWith("INSERT INTO actor (")
        ? sql.replace(", created_at)", ")").replace(`, ${at})`, ")")
        : sql,
    })),
  );
  await migrate(project, PROJECT_MIGRATIONS);
  assert.deepEqual(await levels(project), expected);
  project.close();
});
