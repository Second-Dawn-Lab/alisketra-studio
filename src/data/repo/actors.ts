// The global actor library, shared by all projects. An actor has versions: a draft is worked on, an approved version
// is locked, and changing an approved actor starts the next draft. Nothing approved is ever overwritten.

import type { Database, Statement, Workspace } from "../database.ts";
import {
  AGES,
  BODIES,
  GENDERS,
  GREY_BASICS,
  HEIGHTS,
  OUTFITS,
  oneOf,
  outfitWords,
  type Identity,
  type Outfit,
} from "../identity.ts";
import {
  CANDIDATE_SLOT,
  CUTOUT_SLOT,
  LIKENESS_LEVELS,
  PHOTO_ROLES,
  PRIVATE_SLOTS,
  readiness,
  REFERENCE_LIMIT,
  REFERENCE_SLOT,
  SHEET_TILES,
  TEST_TILES,
  type PhotoRole,
} from "../photoshoot.ts";
import { sameOutfit } from "../outfit.ts";
import { lineage } from "../redo.ts";
import { checkWords } from "../safety.ts";
import type { Actor, ActorVersion, Likeness, ReferenceMode } from "../types.ts";
import { newId, updateStatement } from "../util.ts";
import { removeUnreferenced } from "./assets.ts";
import {
  chooseStatements,
  listCandidates,
  removeCandidate,
  removeCandidatesOf,
  settleStatements,
  uploadCandidate,
  type Candidate,
  type Mark,
} from "./images.ts";
import { parseSnapshot, type StyleSnapshot } from "./styles.ts";

export class LockedVersionError extends Error {
  constructor() {
    super("This version is approved and locked. Choose “Change this actor” first.");
    this.name = "LockedVersionError";
  }
}

export const versionOwner = (versionId: string) => ({
  type: "actor_version" as const,
  id: versionId,
});

interface VersionRow {
  id: string;
  actorId: string;
  number: number;
  status: string;
  age: string;
  gender: string;
  body: string;
  height: string;
  face: string;
  features: string;
  style: string;
  referenceMode: string;
  likeness: string;
  outfit: string;
  outfitText: string;
  createdAt: string;
  approvedAt: string | null;
}

const VERSION_COLUMNS = `id, actor_id AS actorId, number, status, age, gender, body, height, face, features, style,
  reference_mode AS referenceMode, likeness, outfit, outfit_text AS outfitText, created_at AS createdAt,
  approved_at AS approvedAt`;

const MODES: { value: ReferenceMode }[] = [
  { value: "inspiration" },
  { value: "likeness" },
  { value: "transform" },
];

const toVersion = (row: VersionRow): ActorVersion => ({
  ...row,
  status: row.status === "approved" ? "approved" : "draft",
  age: oneOf(AGES, row.age, "adult"),
  gender: oneOf(GENDERS, row.gender, "unspecified"),
  body: oneOf(BODIES, row.body, "unspecified"),
  height: oneOf(HEIGHTS, row.height, "average"),
  style: parseSnapshot(row.style),
  referenceMode: oneOf(MODES, row.referenceMode, "inspiration"),
  likeness: oneOf(LIKENESS_LEVELS, row.likeness, "close"),
  outfit: oneOf(OUTFITS, row.outfit, "grey"),
});

export async function getVersion(db: Database, versionId: string): Promise<ActorVersion | null> {
  const [row] = await db.select<VersionRow>(
    `SELECT ${VERSION_COLUMNS} FROM actor_version WHERE id = ?`,
    [versionId],
  );
  return row ? toVersion(row) : null;
}

export async function listActors(db: Database): Promise<Actor[]> {
  const [actors, versions, pictures] = await Promise.all([
    db.select<{
      id: string;
      name: string;
      notes: string;
      coverImageId: string | null;
      fromPhoto: number;
      wasMinor: number;
    }>(
      `SELECT id, name, notes, cover_image_id AS coverImageId, from_photo AS fromPhoto, was_minor AS wasMinor
         FROM actor ORDER BY name COLLATE NOCASE, rowid`,
    ),
    db.select<VersionRow>(`SELECT ${VERSION_COLUMNS} FROM actor_version ORDER BY number, rowid`),
    db.select<{
      versionId: string;
      slot: string;
      chosen: number;
      imageId: string;
      path: string;
    }>(
      `SELECT c.owner_id AS versionId, c.slot, c.chosen, i.id AS imageId, i.path
         FROM candidate c JOIN image i ON i.id = c.image_id
        WHERE c.owner_type = 'actor_version' ORDER BY c.rowid`,
    ),
  ]);
  return actors.flatMap((actor) => {
    const mine = versions.filter((v) => v.actorId === actor.id).map(toVersion);
    const latest = mine.at(-1);
    if (!latest) return [];
    const approved = mine.filter((v) => v.status === "approved").at(-1) ?? null;
    const own = pictures.filter((p) => mine.some((v) => v.id === p.versionId));
    const candidates = own.filter((p) => p.slot === CANDIDATE_SLOT);
    const master = (version: ActorVersion | null) =>
      candidates.find((p) => p.versionId === version?.id && p.chosen === 1);
    // The chosen cover, else the best picture there is. Never a reference photo.
    const cover =
      own.find((p) => p.imageId === actor.coverImageId && !PRIVATE_SLOTS.includes(p.slot)) ??
      master(approved) ??
      master(latest) ??
      candidates[0];
    const marks = { fromPhoto: actor.fromPhoto === 1, wasMinor: actor.wasMinor === 1 };
    return [{ ...actor, ...marks, coverPath: cover?.path ?? null, latest, approved }];
  });
}

export async function getActor(db: Database, id: string): Promise<Actor | null> {
  return (await listActors(db)).find((a) => a.id === id) ?? null;
}

export async function addActor(db: Database, name?: string, id = newId()): Promise<string> {
  const count = (await db.select<{ n: number }>("SELECT COUNT(*) AS n FROM actor"))[0].n;
  const now = new Date().toISOString();
  await db.batch([
    {
      sql: "INSERT INTO actor (id, name, created_at) VALUES (?, ?, ?)",
      params: [id, name ?? `Actor_${String(count + 1).padStart(3, "0")}`, now],
    },
    {
      // The likeness is named: databases made earlier default to a level that no longer exists.
      sql: `INSERT INTO actor_version (id, actor_id, number, likeness, created_at)
            VALUES (?, ?, 1, 'close', ?)`,
      params: [newId(), id, now],
    },
  ]);
  return id;
}

export async function updateActor(
  db: Database,
  id: string,
  patch: { name?: string; notes?: string; coverImageId?: string | null },
): Promise<void> {
  const statement = updateStatement("actor", id, {
    name: patch.name,
    notes: patch.notes,
    cover_image_id: patch.coverImageId,
  });
  if (statement) await db.batch([statement]);
}

export async function requireDraft(db: Database, versionId: string): Promise<ActorVersion> {
  const version = await getVersion(db, versionId);
  if (!version) throw new Error("That actor no longer exists.");
  if (version.status === "approved") throw new LockedVersionError();
  return version;
}

export type VersionPatch = Partial<Identity> & {
  referenceMode?: ReferenceMode;
  likeness?: Likeness;
  outfit?: Outfit;
  outfitText?: string;
};

const SHEET_SLOTS = [...SHEET_TILES, ...TEST_TILES].map((t) => t.slot);

/** Whether the photoshoot's outfit is settled: the sheet or the test already shows it. */
export const outfitLocked = (pictures: Pick<Candidate, "slot">[]): boolean =>
  pictures.some((p) => SHEET_SLOTS.includes(p.slot));

export async function updateVersion(
  db: Database,
  versionId: string,
  patch: VersionPatch,
): Promise<void> {
  const before = await requireDraft(db, versionId);
  const { age, gender, body, height, face, features, referenceMode, likeness } = patch;
  const { outfit, outfitText } = patch;
  const dresses =
    (outfit !== undefined && outfit !== before.outfit) ||
    (outfitText !== undefined && outfitText !== before.outfitText);
  if (dresses && outfitLocked(await listActorPictures(db, versionId))) {
    throw new Error("The outfit is settled once the sheet has pictures.");
  }
  const statement = updateStatement("actor_version", versionId, {
    age,
    gender,
    body,
    height,
    face,
    features,
    reference_mode: referenceMode,
    likeness,
    outfit,
    outfit_text: outfitText,
  });
  if (statement) await db.batch([statement]);
}

// --- Photos of real people ----------------------------------------------------

export interface Photo extends Candidate {
  /** What it shows, for "Transform my photo". */
  role: PhotoRole;
  /** When the user confirmed that it may be used; empty if never. */
  consentAt: string;
}

function noted(picture: Pick<Candidate, "context">): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(picture.context);
    return value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/**
 * The photos of a version, front first. A photo uploaded without a role takes the first one still free, in the order
 * front, side, full body.
 */
export function photosOf(pictures: Candidate[]): Photo[] {
  const references = pictures.filter((p) => p.slot === REFERENCE_SLOT);
  const stored = (p: Candidate) => PHOTO_ROLES.find((r) => r.value === noted(p).role)?.value;
  const taken = new Set(references.map(stored));
  const free = PHOTO_ROLES.map((r) => r.value).filter((role) => !taken.has(role));
  const order = (photo: Photo) => PHOTO_ROLES.findIndex((r) => r.value === photo.role);
  return references
    .map((picture) => ({
      ...picture,
      role: stored(picture) ?? free.shift() ?? "body",
      consentAt: String(noted(picture).consentAt ?? ""),
    }))
    .sort((x, y) => order(x) - order(y));
}

/** The pictures with the background taken away, by the path of the photo each was made from. */
export const cutoutsOf = (pictures: Candidate[]): Map<string, Candidate> =>
  new Map(
    pictures.filter((p) => p.slot === CUTOUT_SLOT).map((p) => [String(noted(p).of ?? ""), p]),
  );

const consentStatement = (versionId: string, at: string) => ({
  sql: `UPDATE actor SET photo_consent_at = ?
          WHERE id = (SELECT actor_id FROM actor_version WHERE id = ?)`,
  params: [at, versionId],
});

/** The user confirmed that the photos of this version may be used. Kept on this computer only. */
export async function confirmPhotos(db: Database, versionId: string, at: string): Promise<void> {
  await requireDraft(db, versionId);
  const waiting = photosOf(await listActorPictures(db, versionId)).filter((p) => !p.consentAt);
  if (!waiting.length) return;
  await db.batch([
    ...waiting.map((photo) => ({
      sql: "UPDATE candidate SET context = ? WHERE id = ?",
      params: [JSON.stringify({ ...noted(photo), consentAt: at }), photo.candidateId],
    })),
    consentStatement(versionId, at),
  ]);
}

/** Marked for good: removing the photo does not change what the actor was made from. */
export async function markFromPhoto(db: Database, actorId: string): Promise<void> {
  await db.batch([{ sql: "UPDATE actor SET from_photo = 1 WHERE id = ?", params: [actorId] }]);
}

/** Everything ever written about an actor or asked of a picture of them. */
export async function actorWording(db: Database, actorId: string): Promise<string[]> {
  const versions = await db.select<{ text: string }>(
    `SELECT face || ' . ' || features || ' . ' || outfit_text AS text FROM actor_version WHERE actor_id = ?`,
    [actorId],
  );
  const pictures = await db.select<{ text: string }>(
    `SELECT i.prompt AS text FROM actor_version v
       JOIN candidate c ON c.owner_type = 'actor_version' AND c.owner_id = v.id
       JOIN image i ON i.id = c.image_id
      WHERE v.actor_id = ?`,
    [actorId],
  );
  return [...versions, ...pictures].map((row) => row.text);
}

/** The actor's own look: a version of a library style or a preset. */
export async function setActorStyle(
  library: Workspace,
  versionId: string,
  style: StyleSnapshot,
): Promise<void> {
  const before = (await requireDraft(library.db, versionId)).style;
  await library.db.batch([
    {
      sql: "UPDATE actor_version SET style = ? WHERE id = ?",
      params: [JSON.stringify(style), versionId],
    },
  ]);
  if (before) await removeUnreferenced(library, [before.board, ...before.references]);
}

/** "Change this actor": the draft to work on, a copy of the approved version if there is none. */
export async function newDraft(db: Database, actorId: string): Promise<string> {
  const [latest] = await db.select<{ id: string; status: string; number: number }>(
    "SELECT id, status, number FROM actor_version WHERE actor_id = ? ORDER BY number DESC LIMIT 1",
    [actorId],
  );
  if (!latest) throw new Error("That actor no longer exists.");
  if (latest.status !== "approved") return latest.id;
  const id = newId();
  await db.batch([
    {
      sql: `INSERT INTO actor_version
              (id, actor_id, number, status, age, gender, body, height, face, features, style, reference_mode,
               likeness, outfit, outfit_text, created_at)
            SELECT ?, actor_id, number + 1, 'draft', age, gender, body, height, face, features, style,
              reference_mode, likeness, outfit, outfit_text, ?
              FROM actor_version WHERE id = ?`,
      params: [id, new Date().toISOString(), latest.id],
    },
    {
      // The draft starts with the same pictures; they are shared, not copied.
      sql: `INSERT INTO candidate (id, owner_type, owner_id, image_id, slot, chosen, mark, context)
            SELECT lower(hex(randomblob(16))), owner_type, ?, image_id, slot, chosen, mark, context
              FROM candidate WHERE owner_type = 'actor_version' AND owner_id = ? ORDER BY rowid`,
      params: [id, latest.id],
    },
  ]);
  return id;
}

export async function deleteActor(library: Workspace, id: string): Promise<void> {
  const versions = await library.db.select<{ id: string; style: string }>(
    "SELECT id, style FROM actor_version WHERE actor_id = ?",
    [id],
  );
  for (const version of versions) await removeCandidatesOf(library, versionOwner(version.id));
  await library.db.batch([
    { sql: "DELETE FROM actor WHERE id = ?", params: [id] },
    { sql: "INSERT OR IGNORE INTO deleted_actor (id) VALUES (?)", params: [id] },
  ]);
  await removeUnreferenced(
    library,
    versions.flatMap((v) => {
      const style = parseSnapshot(v.style);
      return style ? [style.board, ...style.references] : [];
    }),
  );
}

// --- The photoshoot -----------------------------------------------------------

export const listActorPictures = (db: Database, versionId: string): Promise<Candidate[]> =>
  listCandidates(db, versionOwner(versionId));

export interface PhotoUpload {
  /** When the user confirmed that the photo may be used. */
  consentAt?: string;
  /** What it shows, for "Transform my photo". It takes the place of the photo already in that role. */
  role?: PhotoRole;
}

/** A picture of the user's own. In the sheet and the test it becomes the tile's picture at once. */
export async function uploadActorPicture(
  library: Workspace,
  versionId: string,
  slot: string,
  sourcePath: string,
  { consentAt, role }: PhotoUpload = {},
): Promise<void> {
  const version = await requireDraft(library.db, versionId);
  let replaced: Photo | undefined;
  if (slot === REFERENCE_SLOT) {
    if (version.referenceMode !== "inspiration" && !consentAt) {
      throw new Error("Confirm the photo before it is used.");
    }
    const photos = photosOf(await listActorPictures(library.db, versionId));
    replaced = role && photos.find((p) => p.role === role);
    if (!replaced && photos.length >= REFERENCE_LIMIT) {
      throw new Error(`An actor takes at most ${REFERENCE_LIMIT} reference photos.`);
    }
  }
  const note = { consentAt, role };
  await uploadCandidate(library, versionOwner(versionId), sourcePath, {
    slot,
    chosen: !PRIVATE_SLOTS.includes(slot) && slot !== CANDIDATE_SLOT,
    context: consentAt || role ? JSON.stringify(note) : undefined,
  });
  if (consentAt) await library.db.batch([consentStatement(versionId, consentAt)]);
  if (replaced) await removeActorPicture(library, versionId, replaced.candidateId);
}

/** The version's outfit, changed to what a picture shows. The sheet having settled it does not stand in the way. */
export function outfitStatements(versionId: string, words: string): Statement[] {
  const grey = sameOutfit(words, GREY_BASICS);
  return [
    grey
      ? { sql: "UPDATE actor_version SET outfit = 'grey' WHERE id = ?", params: [versionId] }
      : {
          sql: "UPDATE actor_version SET outfit = 'custom', outfit_text = ? WHERE id = ?",
          params: [words, versionId],
        },
  ];
}

/** Outfit words as typed, ready to be kept; refuses what may not be drawn. */
export function cleanOutfit(words: string, fromPhoto = false): string {
  const clean = words.trim().replace(/[\s.,;]+$/, "");
  if (!clean) throw new Error("Describe the outfit first.");
  checkWords({ "Custom outfit": clean }, fromPhoto);
  return clean;
}

/**
 * Makes a picture the one of its slot. A new master picture takes the pictures drawn from another one out of the sheet
 * and the test (they stay as alternatives), and the test is to be judged again.
 *
 * With `outfit`, the words for what this master picture shows: the outfit changes with it, and the sheet and test
 * keep their pictures, now marked as showing the old outfit.
 */
export async function chooseActorPicture(
  db: Database,
  versionId: string,
  candidateId: string,
  outfit?: string,
): Promise<void> {
  const version = await requireDraft(db, versionId);
  const picture = (await listActorPictures(db, versionId)).find(
    (p) => p.candidateId === candidateId,
  );
  if (!picture || PRIVATE_SLOTS.includes(picture.slot)) return;
  const words = picture.slot === CANDIDATE_SLOT && outfit !== undefined;
  const [actor] = await db.select<{ fromPhoto: number }>(
    "SELECT from_photo AS fromPhoto FROM actor WHERE id = ?",
    [version.actorId],
  );
  const clean = words ? cleanOutfit(outfit!, actor?.fromPhoto === 1) : "";
  if (picture.chosen && !words) return;
  const owner = versionOwner(versionId);
  const statements: Statement[] = [
    ...chooseStatements(owner, picture.slot, candidateId),
    ...settleStatements(picture),
  ];
  const changes = words && !sameOutfit(clean, outfitWords(version));
  if (words) {
    const made = { ...lineage(picture), fresh: false, outfit: clean, outfitSet: true };
    statements.push(...outfitStatements(versionId, clean), {
      sql: "UPDATE candidate SET context = ? WHERE id = ?",
      params: [JSON.stringify(made), candidateId],
    });
  }
  if (picture.slot === CANDIDATE_SLOT && !picture.chosen) {
    if (!changes) {
      statements.push({
        sql: `UPDATE candidate SET chosen = 0 WHERE owner_type = ? AND owner_id = ? AND slot NOT IN (?, ?, ?)
                AND image_id IN (SELECT id FROM image WHERE origin = 'generated' AND instr(refs, '"' || ? || '"') = 0)`,
        params: [owner.type, owner.id, CANDIDATE_SLOT, ...PRIVATE_SLOTS, picture.path],
      });
    }
    statements.push({
      sql: `UPDATE candidate SET mark = '' WHERE owner_type = ? AND owner_id = ? AND slot LIKE 'test:%'`,
      params: [owner.type, owner.id],
    });
  }
  await db.batch(statements);
}

/** "Keep this one": the new version stays as an alternative and is no longer shown beside the chosen one. */
export async function keepCurrentPicture(
  db: Database,
  versionId: string,
  candidateId: string,
): Promise<void> {
  await requireDraft(db, versionId);
  const picture = (await listActorPictures(db, versionId)).find(
    (p) => p.candidateId === candidateId,
  );
  if (picture) await db.batch(settleStatements(picture));
}

export async function markTestPose(
  db: Database,
  versionId: string,
  candidateId: string,
  mark: Mark,
): Promise<void> {
  await requireDraft(db, versionId);
  await db.batch([
    {
      sql: "UPDATE candidate SET mark = ? WHERE id = ? AND owner_id = ? AND slot IN (?, ?, ?, ?)",
      params: [mark, candidateId, versionId, ...TEST_TILES.map((t) => t.slot)],
    },
  ]);
}

export async function removeActorPicture(
  library: Workspace,
  versionId: string,
  candidateId: string,
): Promise<void> {
  await requireDraft(library.db, versionId);
  const pictures = await listActorPictures(library.db, versionId);
  const picture = pictures.find((p) => p.candidateId === candidateId);
  await removeCandidate(library, candidateId);
  // A photo takes its cutout with it.
  if (picture?.slot === REFERENCE_SLOT) {
    const cutout = cutoutsOf(pictures).get(picture.path);
    if (cutout) await removeCandidate(library, cutout.candidateId);
  }
}

/** Locks the draft. It needs a look, a master picture, a full sheet and a test marked OK. */
export async function approveVersion(db: Database, versionId: string): Promise<void> {
  const version = await requireDraft(db, versionId);
  if (!version.style) throw new Error("Pick a look for this actor first.");
  const { missing } = readiness(await listActorPictures(db, versionId), outfitWords(version));
  if (missing.length) throw new Error(missing[0]);
  await db.batch([
    {
      sql: "UPDATE actor_version SET status = 'approved', approved_at = ? WHERE id = ?",
      params: [new Date().toISOString(), versionId],
    },
  ]);
}
