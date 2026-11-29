// Turns "draw this" into jobs for the queue. A job draws one picture and stores it with everything that made it.
// A picture whose owner was deleted or approved while it was being drawn is thrown away.

import type { Host, Statement, Workspace } from "../database.ts";
import type { ImageEngine, ImageRequest } from "../engines/image.ts";
import type { Batch, JobSpec } from "../jobs/queue.ts";
import {
  CANDIDATE_SLOT,
  CLOSEUP_SLOT,
  CUTOUT_SLOT,
  EXPRESSION_TILES,
  findTile,
  TEST_TILES,
  TRANSFORM_COUNT,
  type Tile,
} from "../photoshoot.ts";
import {
  ACTOR_SIZE,
  actorCandidatePrompt,
  actorViewPrompt,
  BOARD_SIZE,
  costumePrompt,
  cutoutPrompt,
  editPrompt,
  expressionPrompt,
  SCENE_SIZE,
  styleBoardPrompt,
  styleScenePrompt,
  transformPrompt,
  variation,
  withInstruction,
} from "../prompts.ts";
import { featuresWithout, lineage, type Lineage, type RedoMode } from "../redo.ts";
import { outfitWords } from "../identity.ts";
import { outfitOf, sameOutfit, showsOldOutfit } from "../outfit.ts";
import {
  actorWording,
  cleanOutfit,
  cutoutsOf,
  getActor,
  getVersion,
  listActorPictures,
  markFromPhoto,
  outfitStatements,
  photosOf,
  requireDraft,
  versionOwner,
} from "../repo/actors.ts";
import {
  characterOwner,
  COSTUME_SLOT,
  listCharacters,
  type CostumeContext,
} from "../repo/characters.ts";
import {
  addCandidateStatements,
  imageRecord,
  listCandidates,
  type Candidate,
  type ImageRecord,
} from "../repo/images.ts";
import { getProjectStyle } from "../repo/projectStyle.ts";
import { getStyle, styleOwner, type LibraryStyle, type StyleSnapshot } from "../repo/styles.ts";
import { BLOCKED, checkPrompt, checkWords, hasSexualWording, refusal } from "../safety.ts";
import { removeCandidate } from "../repo/images.ts";
import type { Actor, ActorVersion } from "../types.ts";
import { newId } from "../util.ts";

export interface GenerationContext {
  engine: ImageEngine;
  library: Workspace;
  /** Runs a database write; the app sends it through its save queue so that screens refresh. */
  commit?: (write: () => Promise<void>) => Promise<void>;
  randomSeed?: () => number;
}

/** Which screen element a job belongs to: "<owner id>:<slot>". */
export const jobSubject = (ownerId: string, slot: string) => `${ownerId}:${slot}`;

const randomSeed = () => Math.floor(Math.random() * 2 ** 31);
const seedOf = (context: GenerationContext) => (context.randomSeed ?? randomSeed)();

/** Where a job's picture goes. */
interface Target {
  workspace: Workspace;
  release?: () => Promise<void>;
}

interface Drawing {
  title: string;
  subject: string;
  /** The picture this one is drawn again from. */
  of?: string;
  request: ImageRequest;
  target: () => Promise<Target>;
  /** The statements that keep the picture, or `null` if what it was drawn for is gone or locked. */
  keep: (workspace: Workspace, image: ImageRecord) => Promise<Statement[] | null>;
}

/**
 * One job per drawing; they share their preparation. Every request to the engine is made here, so every prompt is
 * checked here.
 */
function toJobs(context: GenerationContext, drawings: Drawing[]): JobSpec[] {
  for (const drawing of drawings) checkPrompt(drawing.request.prompt);
  const requests = drawings.map((d) => d.request);
  const batch: Batch = { prepare: (run) => context.engine.prepare(requests, run) };
  const commit = context.commit ?? ((write) => write());
  return drawings.map((drawing) => ({
    title: drawing.title,
    subject: drawing.subject,
    of: drawing.of,
    batch,
    run: async (run) => {
      const { workspace, release } = await drawing.target();
      try {
        const path = `assets/images/${newId()}.png`;
        const made = await context.engine.generate(
          drawing.request,
          { root: workspace.root, path },
          run,
        );
        await commit(async () => {
          try {
            const image = imageRecord({ path, origin: "generated", ...made });
            const statements = await drawing.keep(workspace, image);
            if (statements) await workspace.db.batch(statements);
            else await workspace.files.remove(path);
          } catch (e) {
            await workspace.files.remove(path).catch(() => {});
            throw e;
          }
        });
      } finally {
        await release?.();
      }
    },
  }));
}

const inLibrary = (context: GenerationContext) => async () => ({ workspace: context.library });

// --- Actors -------------------------------------------------------------------

/** The version a project casts: the approved one, else the draft. */
export const castVersion = (actor: Actor): ActorVersion => actor.approved ?? actor.latest;

async function draftOf(context: GenerationContext, versionId: string) {
  const version = await requireDraft(context.library.db, versionId);
  const actor = await getActor(context.library.db, version.actorId);
  if (!actor) throw new Error("That actor no longer exists.");
  const pictures = await listActorPictures(context.library.db, versionId);
  return { version, actor, pictures };
}

/** Whether a version can still take pictures. */
async function stillDraft(context: GenerationContext, versionId: string) {
  return (await getVersion(context.library.db, versionId))?.status === "draft";
}

/**
 * Refuses words that ask for nudity or sexual content, and any actor once saved as under eighteen who has ever been
 * described or drawn that way. `asked`: further words for this picture, by the name of their field.
 */
async function guardActor(
  context: GenerationContext,
  actor: Actor,
  version: ActorVersion,
  asked: Record<string, string> = {},
  pictures: Candidate[] = [],
) {
  const fromPhoto = actor.fromPhoto || photosOf(pictures).length > 0;
  if (actor.wasMinor) {
    const written = (await actorWording(context.library.db, actor.id)).filter(hasSexualWording);
    if (written.length) throw refusal(written, fromPhoto, BLOCKED.actor);
  }
  checkWords(
    {
      "Face and body": version.face,
      "Must-have features": version.features,
      "Custom outfit": version.outfit === "custom" ? version.outfitText : "",
      Look: version.style?.prompt ?? "",
      ...asked,
    },
    fromPhoto,
  );
}

/** A picture to draw from must not itself have been asked for in sexual words. */
function usable<T extends Candidate>(picture: T): T {
  if (hasSexualWording(picture.prompt)) throw refusal([picture.prompt], false, BLOCKED.picture);
  return picture;
}

/** The photos of a version, for a way of using them that needs the user's confirmation. */
function confirmedPhotos(version: ActorVersion, pictures: Candidate[]) {
  const photos = photosOf(pictures);
  if (version.referenceMode !== "inspiration" && photos.some((p) => !p.consentAt)) {
    throw new Error("Confirm each photo before it is used.");
  }
  return photos;
}

function candidateRequests(
  context: GenerationContext,
  { version, pictures }: Draft,
  count: number,
  seed: number,
): ImageRequest[] {
  const { style, referenceMode } = version;
  if (!style) throw new Error("Pick a look for this actor first.");
  const photos = confirmedPhotos(version, pictures);
  const request = (prompt: string, paths: string[], i: number): ImageRequest => ({
    kind: paths.length ? "sheet" : "text-to-image",
    prompt,
    seed: seed + i,
    ...ACTOR_SIZE,
    references: paths.map((path) => librarySource(context, path)),
  });

  if (referenceMode === "transform") {
    if (!photos.some((p) => p.role === "front")) {
      throw new Error("Upload a photo of the face from the front first.");
    }
    const cutouts = cutoutsOf(pictures);
    const ready = photos.map((photo) => ({ role: photo.role, cutout: cutouts.get(photo.path) }));
    if (ready.some((p) => !p.cutout)) {
      throw new Error("The photos need their backgrounds removed first.");
    }
    const prompt = transformPrompt({
      style,
      identity: version,
      likeness: version.likeness,
      photos: ready.map((p) => p.role),
    });
    const paths = ready.map((p) => p.cutout!.path);
    return Array.from({ length: count }, (_, i) => request(prompt, paths, i));
  }

  if (!version.face.trim() && !version.features.trim() && !photos.length) {
    throw new Error("Describe the face and body, or upload a reference photo.");
  }
  const paths = photos.map((p) => p.path);
  return Array.from({ length: count }, (_, i) =>
    request(
      actorCandidatePrompt({
        style,
        identity: version,
        variation: variation(i, seed % 997, version.face),
        references: paths.length ? { mode: referenceMode, count: paths.length } : null,
      }),
      paths,
      i,
    ),
  );
}

/**
 * Marks the actor as made from a real photo, as soon as a photo of this version is drawn from. Written straight to the
 * database: jobs are made inside the app's save queue, which `commit` would wait for.
 */
async function usePhotos(context: GenerationContext, draft: Draft) {
  if (!photosOf(draft.pictures).length || draft.actor.fromPhoto) return;
  await markFromPhoto(context.library.db, draft.actor.id);
}

/** Candidates for the master picture. With "Transform my photo" there are always four versions of the person. */
export async function actorCandidateJobs(
  context: GenerationContext,
  versionId: string,
  count: number,
): Promise<JobSpec[]> {
  const draft = await draftOf(context, versionId);
  const transform = draft.version.referenceMode === "transform";
  await guardActor(context, draft.actor, draft.version, {}, draft.pictures);
  const wanted = transform ? TRANSFORM_COUNT : count;
  const jobs = toJobs(
    context,
    candidateRequests(context, draft, wanted, seedOf(context)).map((request, i) => ({
      title: `${draft.actor.name}: ${transform ? "version" : "candidate"} ${i + 1} of ${wanted}`,
      subject: jobSubject(versionId, CANDIDATE_SLOT),
      request,
      target: inLibrary(context),
      keep: async (_: Workspace, image: ImageRecord) =>
        (await stillDraft(context, versionId))
          ? addCandidateStatements(versionOwner(versionId), image, {
              slot: CANDIDATE_SLOT,
              context: JSON.stringify({ outfit: outfitWords(draft.version) }),
            })
          : null,
    })),
  );
  await usePhotos(context, draft);
  return jobs;
}

/** The screen element of the job that takes a photo's background away. */
export const cutoutSlot = (photoId: string) => `${CUTOUT_SLOT}:${photoId}`;

/**
 * Takes the background away from these photos of "Transform my photo". A photo that was done before is done again,
 * and the old picture goes.
 */
export async function actorCutoutJobs(
  context: GenerationContext,
  versionId: string,
  photoIds: string[],
): Promise<JobSpec[]> {
  const draft = await draftOf(context, versionId);
  await guardActor(context, draft.actor, draft.version, {}, draft.pictures);
  const done = cutoutsOf(draft.pictures);
  const wanted = confirmedPhotos(draft.version, draft.pictures).filter((p) =>
    photoIds.includes(p.candidateId),
  );
  const seed = seedOf(context);
  const jobs = toJobs(
    context,
    wanted.map((photo, i) => ({
      title: `${draft.actor.name}: removing a photo’s background`,
      subject: jobSubject(versionId, cutoutSlot(photo.candidateId)),
      request: {
        kind: "cutout" as const,
        prompt: cutoutPrompt(),
        seed: seed + i,
        // The workflow keeps the photo's own shape.
        ...ACTOR_SIZE,
        references: [librarySource(context, photo.path)],
      },
      target: inLibrary(context),
      keep: async (_: Workspace, image: ImageRecord) => {
        if (!(await stillDraft(context, versionId))) return null;
        const now = await listActorPictures(context.library.db, versionId);
        return photosOf(now).some((p) => p.path === photo.path)
          ? addCandidateStatements(versionOwner(versionId), image, {
              slot: CUTOUT_SLOT,
              context: JSON.stringify({ of: photo.path }),
            })
          : null;
      },
    })),
  );
  await usePhotos(context, draft);
  for (const photo of wanted) {
    const old = done.get(photo.path);
    if (old) await removeCandidate(context.library, old.candidateId);
  }
  return jobs;
}

/**
 * Fills tiles of the sheet or the consistency test. Views and test poses are drawn from the master picture;
 * expressions are edits of the close-up portrait. A tile that has a picture keeps it: the new one waits beside it.
 */
export async function actorViewJobs(
  context: GenerationContext,
  versionId: string,
  slots: string[],
): Promise<JobSpec[]> {
  const draft = await draftOf(context, versionId);
  await guardActor(context, draft.actor, draft.version, {}, draft.pictures);
  const seed = seedOf(context);
  const tiles = slots.map(findTile).filter((t): t is Tile => !!t);
  return toJobs(
    context,
    tiles.map((tile, i) => {
      const { request, made, current } = tileDrawing(context, draft, tile, seed + i);
      return {
        title: `${draft.actor.name}: ${tile.label.toLowerCase()}`,
        subject: jobSubject(versionId, tile.slot),
        request,
        target: inLibrary(context),
        keep: tileKeeper(context, versionId, tile.slot, made, current),
      };
    }),
  );
}

type Draft = Awaited<ReturnType<typeof draftOf>>;

const librarySource = (context: GenerationContext, path: string) => ({
  root: context.library.root,
  path,
});

const chosenIn = (pictures: Candidate[], slot: string) =>
  pictures.find((p) => p.slot === slot && p.chosen);

/** What is asked of the engine for one tile, and what the new picture depends on. */
function tileDrawing(
  context: GenerationContext,
  { version, pictures }: Draft,
  tile: Tile,
  seed: number,
) {
  const expression = EXPRESSION_TILES.includes(tile);
  const base = expression ? CLOSEUP_SLOT : CANDIDATE_SLOT;
  const source = chosenIn(pictures, base);
  if (!source) {
    throw new Error(
      expression
        ? "Expressions are made from the close-up portrait. Draw or choose one first."
        : "Pick a master picture first.",
    );
  }
  const words = outfitWords(version);
  // The test shows that the actor holds up in new poses, with the references a shot would use. A close-up in another
  // outfit would bring that outfit back.
  const portrait = TEST_TILES.includes(tile) ? chosenIn(pictures, CLOSEUP_SLOT) : undefined;
  const closeup = portrait && !showsOldOutfit(portrait, pictures, words) ? portrait : undefined;
  const references = [source, ...(closeup ? [closeup] : [])].map((p) =>
    librarySource(context, usable(p).path),
  );
  const worn = outfitOf(source, pictures);
  const request: ImageRequest = {
    kind: expression ? "edit" : "sheet",
    prompt: expression
      ? expressionPrompt(version, tile.view, version.style)
      : actorViewPrompt(
          version,
          tile.view,
          references.length,
          worn !== null && sameOutfit(worn, words),
        ),
    seed,
    ...ACTOR_SIZE,
    references,
  };
  // An expression shows what its close-up shows; a view is drawn in the outfit of the day.
  const made: Lineage = expression
    ? { source: source.path, outfit: worn ?? undefined }
    : { outfit: words };
  return { request, made, current: { slot: base, path: source.path } };
}

/**
 * Keeps a tile's new picture. It becomes the tile's picture only if the tile has none, and only if what it was drawn
 * from is still chosen (that may have changed while it waited in the queue).
 */
function tileKeeper(
  context: GenerationContext,
  versionId: string,
  slot: string,
  made: Lineage,
  current: { slot: string; path: string } | null,
) {
  return async (_: Workspace, image: ImageRecord) => {
    if (!(await stillDraft(context, versionId))) return null;
    const now = await listActorPictures(context.library.db, versionId);
    const valid = !current || chosenIn(now, current.slot)?.path === current.path;
    const version = (await getVersion(context.library.db, versionId))!;
    const words = outfitWords(version);
    const old = chosenIn(now, slot);
    // A picture in the outfit of the day takes the place of one in an old outfit; that one stays as an alternative.
    const replaces =
      !!old &&
      showsOldOutfit(old, now, words) &&
      made.outfit !== undefined &&
      sameOutfit(made.outfit, words);
    return addCandidateStatements(versionOwner(versionId), image, {
      slot,
      chosen: valid && (!old || replaces),
      context: Object.keys(made).length ? JSON.stringify(made) : "",
    });
  };
}

// --- Redo ---------------------------------------------------------------------

export interface Redo {
  /** The picture to do again. */
  candidateId: string;
  /** What should change; empty for simply another try. */
  instruction: string;
  mode: RedoMode;
  /**
   * A quick edit of an actor's master picture that changes the outfit: its words. The new picture then becomes the
   * master, and the outfit follows it.
   */
  outfit?: string;
}

/** A quick edit of a picture. */
const editRequest = (
  context: GenerationContext,
  picture: Candidate,
  prompt: string,
  size: { width: number; height: number },
  seed: number,
): ImageRequest => ({
  kind: "edit",
  prompt,
  seed,
  ...size,
  references: [librarySource(context, usable(picture).path)],
});

const redoLineage = (picture: Candidate, redo: Redo): Lineage => ({
  from: picture.candidateId,
  mode: redo.mode,
  instruction: redo.instruction.trim() || undefined,
});

/** An actor's candidate, sheet tile or test pose again. The new picture is another version; nothing is replaced. */
export async function actorRedoJobs(
  context: GenerationContext,
  versionId: string,
  redo: Redo,
): Promise<JobSpec[]> {
  const draft = await draftOf(context, versionId);
  const picture = draft.pictures.find((p) => p.candidateId === redo.candidateId);
  if (!picture) throw new Error("That picture no longer exists.");
  const { actor } = draft;
  await guardActor(
    context,
    actor,
    draft.version,
    { "What should change?": redo.instruction, "Custom outfit (new)": redo.outfit ?? "" },
    draft.pictures,
  );
  const dresses =
    redo.outfit !== undefined &&
    redo.mode === "edit" &&
    picture.slot === CANDIDATE_SLOT &&
    picture.chosen;
  const outfit = dresses ? cleanOutfit(redo.outfit!, actor.fromPhoto) : undefined;
  // What the instruction takes away is not asked for again by the actor's own description.
  const version = {
    ...draft.version,
    features: featuresWithout(draft.version.features, redo.instruction),
    face: featuresWithout(draft.version.face, redo.instruction),
  };
  const edit = redo.mode === "edit" && !!redo.instruction.trim();
  const seed = seedOf(context);
  const made = redoLineage(picture, { ...redo, mode: edit ? "edit" : "redraw" });
  const tile = findTile(picture.slot);

  let request: ImageRequest;
  let current: { slot: string; path: string } | null = null;
  if (edit) {
    request = editRequest(
      context,
      picture,
      editPrompt(redo.instruction, version, version.style),
      ACTOR_SIZE,
      seed,
    );
    if (tile) made.source = lineage(picture).source;
    made.outfit = outfit ?? outfitOf(picture, draft.pictures) ?? undefined;
    if (outfit !== undefined) made.outfitSet = true;
  } else {
    const drawing = tile
      ? tileDrawing(context, { ...draft, version }, tile, seed)
      : { request: candidateRequests(context, { ...draft, version }, 1, seed)[0] };
    request = {
      ...drawing.request,
      prompt: withInstruction(drawing.request.prompt, redo.instruction),
    };
    if ("made" in drawing) {
      made.source = drawing.made.source;
      made.outfit = drawing.made.outfit;
      current = drawing.current;
    } else {
      made.outfit = outfitWords(version);
    }
  }
  if (tile) made.fresh = true;
  else if (!edit) await usePhotos(context, draft);
  const slot = picture.slot;
  return toJobs(context, [
    {
      title: `${actor.name}: ${tile ? tile.label.toLowerCase() : "candidate"}, ${edit ? "edit" : "redraw"}`,
      subject: jobSubject(versionId, slot),
      of: picture.candidateId,
      request,
      target: inLibrary(context),
      keep: async (workspace, image) => {
        if (tile) return tileKeeper(context, versionId, slot, made, current)(workspace, image);
        if (!(await stillDraft(context, versionId))) return null;
        const now = await listActorPictures(context.library.db, versionId);
        // Only while the picture it was made from is still the master.
        const master = outfit !== undefined && chosenIn(now, slot)?.path === picture.path;
        const owner = versionOwner(versionId);
        return [
          ...addCandidateStatements(owner, image, {
            slot,
            chosen: master,
            context: JSON.stringify(master ? { ...made, fresh: false } : made),
          }),
          ...(master
            ? [
                ...outfitStatements(versionId, outfit!),
                {
                  sql: `UPDATE candidate SET mark = '' WHERE owner_type = ? AND owner_id = ? AND slot LIKE 'test:%'`,
                  params: [owner.type, owner.id],
                },
              ]
            : []),
        ];
      },
    },
  ]);
}

// --- Costume tests --------------------------------------------------------------

/** Whether the actor is already drawn the way the project is. */
export const looksLikeProject = (actor: StyleSnapshot | null, project: StyleSnapshot): boolean =>
  actor?.styleId === project.styleId && actor.version === project.version;

/**
 * A costume test: the character's actor in the character's wardrobe, redrawn in the project's style if the actor
 * looks different. The picture is kept in the project, which is opened again when the job runs.
 */
export async function costumeJobs(
  context: GenerationContext,
  host: Host,
  project: Workspace,
  characterId: string,
): Promise<JobSpec[]> {
  const character = (await listCharacters(project.db)).find((c) => c.id === characterId);
  if (!character) throw new Error("That character no longer exists.");
  const actor = character.actorId && (await getActor(context.library.db, character.actorId));
  if (!actor) throw new Error("Cast an actor first.");
  const version = castVersion(actor);
  const master = (await listActorPictures(context.library.db, version.id)).find(
    (p) => p.slot === CANDIDATE_SLOT && p.chosen,
  );
  if (!master) throw new Error(`${actor.name} has no master picture yet. Finish the actor first.`);
  const style = await getProjectStyle(project.db);
  if (!style) throw new Error("Pick a style for this project first.");
  const wardrobe = character.wardrobe.trim();
  if (!wardrobe) throw new Error("Describe the wardrobe first.");
  await guardActor(context, actor, version, { Wardrobe: wardrobe, "Project style": style.prompt });
  usable(master);

  const restyle = looksLikeProject(version.style, style) ? null : style;
  const wanted: CostumeContext = {
    actorId: actor.id,
    masterPath: master.path,
    restyledTo: restyle ? `${restyle.styleId}@${restyle.version}` : "",
    wardrobe,
  };
  const path = project.root;
  return toJobs(context, [
    {
      title: `${character.name}: ${restyle ? "costume" : "wardrobe"} test`,
      subject: jobSubject(characterId, COSTUME_SLOT),
      request: {
        kind: "sheet",
        prompt: costumePrompt(version, wardrobe, restyle),
        seed: seedOf(context),
        ...ACTOR_SIZE,
        references: [{ root: context.library.root, path: master.path }],
      },
      // The project may have been closed since; opening it again counts it as in use.
      target: async () => {
        const workspace = await host.openWorkspace(path);
        return { workspace, release: () => host.closeWorkspace(workspace.root) };
      },
      keep: async (workspace, image) => {
        const still = (await listCharacters(workspace.db)).find((c) => c.id === characterId);
        return still?.actorId === actor.id
          ? addCandidateStatements(characterOwner(characterId), image, {
              slot: COSTUME_SLOT,
              context: JSON.stringify(wanted),
            })
          : null;
      },
    },
  ]);
}

// --- Styles -------------------------------------------------------------------

async function usableStyle(context: GenerationContext, styleId: string) {
  const style = await getStyle(context.library.db, styleId);
  if (!style) throw new Error("That style no longer exists.");
  if (!style.prompt.trim()) throw new Error("Describe the style first.");
  return style;
}

/** The board: words, with the reference pictures looked at for their style only. */
function boardRequest(context: GenerationContext, style: LibraryStyle, seed: number): ImageRequest {
  const references = style.references.map((path) => librarySource(context, path));
  return {
    kind: references.length ? "style" : "text-to-image",
    prompt: styleBoardPrompt(style, references.length),
    seed,
    ...BOARD_SIZE,
    references,
  };
}

function styleJob(
  context: GenerationContext,
  style: LibraryStyle,
  drawing: { title: string; slot: "board" | "scene"; request: ImageRequest; made?: Lineage },
): JobSpec[] {
  return toJobs(context, [
    {
      title: `${style.name}: ${drawing.title}`,
      subject: jobSubject(style.id, drawing.slot),
      of: drawing.made?.from,
      request: drawing.request,
      target: inLibrary(context),
      keep: async (workspace, image) =>
        (await getStyle(workspace.db, style.id))
          ? addCandidateStatements(styleOwner(style.id), image, {
              slot: drawing.slot,
              // A tested board is the one "Save" keeps; a new version of a board waits beside it.
              chosen: drawing.slot === "board" && !drawing.made,
              context: drawing.made ? JSON.stringify(drawing.made) : "",
            })
          : null,
    },
  ]);
}

/** "Test this style": one board of four sample scenes. */
export async function styleBoardJobs(
  context: GenerationContext,
  styleId: string,
): Promise<JobSpec[]> {
  const style = await usableStyle(context, styleId);
  const request = boardRequest(context, style, seedOf(context));
  return styleJob(context, style, { title: "style board", slot: "board", request });
}

/** A board again: a quick edit of it, or drawn anew with the instruction added. */
export async function styleRedoJobs(
  context: GenerationContext,
  styleId: string,
  redo: Redo,
): Promise<JobSpec[]> {
  const style = await usableStyle(context, styleId);
  const pictures = await listCandidates(context.library.db, styleOwner(styleId));
  const picture = pictures.find((p) => p.candidateId === redo.candidateId);
  if (!picture) throw new Error("That picture no longer exists.");
  const edit = redo.mode === "edit" && !!redo.instruction.trim();
  const seed = seedOf(context);
  const board = boardRequest(context, style, seed);
  const request = edit
    ? editRequest(context, picture, editPrompt(redo.instruction, null, style), BOARD_SIZE, seed)
    : { ...board, prompt: withInstruction(board.prompt, redo.instruction) };
  const made: Lineage = {
    ...redoLineage(picture, { ...redo, mode: edit ? "edit" : "redraw" }),
    fresh: true,
  };
  return styleJob(context, style, {
    title: edit ? "board, edit" : "board, redraw",
    slot: "board",
    request,
    made,
  });
}

/** "Test with my own scene": from words alone, exactly as a shot is drawn. */
export async function styleSceneJobs(
  context: GenerationContext,
  styleId: string,
  scene: string,
): Promise<JobSpec[]> {
  const style = await usableStyle(context, styleId);
  if (!scene.trim()) throw new Error("Describe your scene first.");
  return styleJob(context, style, {
    title: "your scene",
    slot: "scene",
    request: {
      kind: "text-to-image",
      prompt: styleScenePrompt(style, scene),
      seed: seedOf(context),
      ...SCENE_SIZE,
      references: [],
    },
  });
}
