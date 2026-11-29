// Generated and uploaded pictures with what made them, and the candidates an asset chooses from. Every candidate
// belongs to a slot of its owner ("the side view of this actor"); one candidate per slot can be the chosen one.
// Works on a project database and on the studio library alike.

import type { Database, Statement, Workspace } from "../database.ts";
import type { ImageKind } from "../engines/image.ts";
import { lineage } from "../redo.ts";
import { newId } from "../util.ts";
import { importImage, removeUnreferenced } from "./assets.ts";

export interface ImageRecord {
  id: string;
  path: string;
  origin: "generated" | "upload";
  prompt: string;
  seed: number | null;
  engine: string;
  modelLabel: string;
  model: string;
  workflow: ImageKind | "";
  workflowVersion: number | null;
  /** Pictures the generation looked at, as paths. */
  references: string[];
  /** How long the drawing took. */
  seconds: number | null;
  createdAt: string;
}

export type OwnerType = "actor_version" | "style" | "character";

export interface Owner {
  type: OwnerType;
  id: string;
}

export type Mark = "" | "ok" | "not_ok";

export interface Candidate extends ImageRecord {
  candidateId: string;
  slot: string;
  chosen: boolean;
  mark: Mark;
  /** What the picture was drawn for, as JSON, where that can go out of date. */
  context: string;
}

export const imageRecord = (
  values: Partial<ImageRecord> & Pick<ImageRecord, "path" | "origin">,
): ImageRecord => ({
  id: newId(),
  prompt: "",
  seed: null,
  engine: "",
  modelLabel: "",
  model: "",
  workflow: "",
  workflowVersion: null,
  references: [],
  seconds: null,
  createdAt: new Date().toISOString(),
  ...values,
});

export const imageStatement = (image: ImageRecord): Statement => ({
  sql: `INSERT INTO image (id, path, origin, prompt, seed, engine, model_label, model, workflow, workflow_version,
          refs, seconds, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  params: [
    image.id,
    image.path,
    image.origin,
    image.prompt,
    image.seed,
    image.engine,
    image.modelLabel,
    image.model,
    image.workflow,
    image.workflowVersion,
    JSON.stringify(image.references),
    image.seconds,
    image.createdAt,
  ],
});

/** Statements that make one candidate of a slot the chosen one, or none of them with `null`. */
export const chooseStatements = (
  owner: Owner,
  slot: string,
  candidateId: string | null,
): Statement[] => [
  {
    sql: "UPDATE candidate SET chosen = (id = ?) WHERE owner_type = ? AND owner_id = ? AND slot = ?",
    params: [candidateId ?? "", owner.type, owner.id, slot],
  },
];

/** Marks a new version as decided about. */
export function settleStatements(picture: Pick<Candidate, "candidateId" | "context">): Statement[] {
  const made = lineage(picture);
  if (!made.fresh) return [];
  return [
    {
      sql: "UPDATE candidate SET context = ? WHERE id = ?",
      params: [JSON.stringify({ ...made, fresh: false }), picture.candidateId],
    },
  ];
}

export interface Placement {
  slot: string;
  /** Becomes the slot's chosen picture. */
  chosen?: boolean;
  context?: string;
}

/** The statements that add a picture as a candidate of an asset. */
export function addCandidateStatements(
  owner: Owner,
  image: ImageRecord,
  placement: Placement,
): Statement[] {
  const id = newId();
  return [
    imageStatement(image),
    {
      sql: `INSERT INTO candidate (id, owner_type, owner_id, image_id, slot, context) VALUES (?, ?, ?, ?, ?, ?)`,
      params: [id, owner.type, owner.id, image.id, placement.slot, placement.context ?? ""],
    },
    ...(placement.chosen ? chooseStatements(owner, placement.slot, id) : []),
  ];
}

type Row = Omit<Candidate, "references" | "chosen"> & { refs: string; chosen: number };

const COLUMNS = `c.id AS candidateId, c.slot, c.chosen, c.mark, c.context, i.id, i.path, i.origin, i.prompt, i.seed,
  i.engine, i.model_label AS modelLabel, i.model, i.workflow, i.workflow_version AS workflowVersion, i.refs,
  i.seconds, i.created_at AS createdAt`;

/** Oldest first. */
export async function listCandidates(db: Database, owner: Owner): Promise<Candidate[]> {
  const rows = await db.select<Row>(
    `SELECT ${COLUMNS} FROM candidate c JOIN image i ON i.id = c.image_id
      WHERE c.owner_type = ? AND c.owner_id = ? ORDER BY c.rowid`,
    [owner.type, owner.id],
  );
  return rows.map(({ refs, chosen, ...row }) => ({
    ...row,
    chosen: chosen === 1,
    references: parseList(refs),
  }));
}

export function parseList(text: string): string[] {
  try {
    const value: unknown = JSON.parse(text);
    return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];
  } catch {
    return [];
  }
}

/** A picture of the user's own, which counts like a generated one. */
export async function uploadCandidate(
  ws: Workspace,
  owner: Owner,
  sourcePath: string,
  placement: Placement,
): Promise<void> {
  const path = await importImage(ws, sourcePath, "images");
  try {
    await ws.db.batch(
      addCandidateStatements(owner, imageRecord({ path, origin: "upload" }), placement),
    );
  } catch (e) {
    await ws.files.remove(path).catch(() => {});
    throw e;
  }
}

async function remove(ws: Workspace, where: string, params: string[]): Promise<void> {
  const rows = await ws.db.select<{ candidateId: string; imageId: string; path: string }>(
    `SELECT c.id AS candidateId, i.id AS imageId, i.path FROM candidate c JOIN image i ON i.id = c.image_id
      WHERE ${where}`,
    params,
  );
  if (!rows.length) return;
  // A picture can be a candidate of two versions of an actor; it goes with its last one.
  await ws.db.batch(
    rows.flatMap((r) => [
      { sql: "DELETE FROM candidate WHERE id = ?", params: [r.candidateId] },
      {
        sql: `UPDATE actor SET cover_image_id = NULL WHERE cover_image_id = ?
                AND NOT EXISTS (SELECT 1 FROM candidate WHERE image_id = ?)`,
        params: [r.imageId, r.imageId],
      },
    ]),
  );
  await removeUnreferenced(
    ws,
    rows.map((r) => r.path),
  );
}

export const removeCandidate = (ws: Workspace, candidateId: string): Promise<void> =>
  remove(ws, "c.id = ?", [candidateId]);

export const removeCandidatesOf = (ws: Workspace, owner: Owner): Promise<void> =>
  remove(ws, "c.owner_type = ? AND c.owner_id = ?", [owner.type, owner.id]);

// --- Where a picture came from ------------------------------------------------

export type Source = Pick<ImageRecord, "origin" | "engine" | "modelLabel" | "seconds">;

const ENGINE_NAMES: Record<string, string> = { comfyui: "ComfyUI", cloud: "Cloud API" };

/** The badge on a picture: "ComfyUI · Qwen-Image-Edit · 38 s", "Uploaded". */
export function sourceBadge(source: Source): string {
  if (source.origin === "upload") return "Uploaded";
  return [
    ENGINE_NAMES[source.engine] ?? "Generated",
    source.modelLabel,
    source.seconds === null ? "" : `${Math.round(source.seconds)} s`,
  ]
    .filter(Boolean)
    .join(" · ");
}

/**
 * Badges for pictures that are known by their path only (shots, places). A picture without a record is one the user
 * added with an earlier version, or one of the example project's drawings.
 */
export async function sourcesByPath(db: Database): Promise<(path: string) => string> {
  const rows = await db.select<Source & { path: string }>(
    "SELECT path, origin, engine, model_label AS modelLabel, seconds FROM image",
  );
  const known = new Map(rows.map((r) => [r.path, sourceBadge(r)]));
  return (path) => known.get(path) ?? (path.endsWith(".svg") ? "Example drawing" : "Uploaded");
}
