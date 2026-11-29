// The studio's style library, shared by all projects. A style is worked on freely; "Save" keeps a version of it.
// Whoever uses a style (a project, an actor) takes a copy of one version, so later changes never reach it unasked.

import type { Database, Workspace } from "../database.ts";
import { findPreset, PRESET_STYLES, type PresetStyle } from "../styles/presets.ts";
import { newId, updateStatement } from "../util.ts";
import { removeUnreferenced } from "./assets.ts";
import { listCandidates, parseList, removeCandidatesOf, uploadCandidate } from "./images.ts";

export interface StyleFields {
  name: string;
  prompt: string;
  mood: string;
  palette: string;
}

/** One version of a style, as a project or an actor keeps it. */
export interface StyleSnapshot extends StyleFields {
  /** The library style, or a preset's id. */
  styleId: string;
  version: number;
  /** What to expect, in words. */
  description: string;
  /** The preset whose bundled board shows the style while it has no board of its own. */
  preset: string;
  /** Pictures that show the style, as paths in the workspace that holds the snapshot. */
  references: string[];
  /** The style board, as a path in that workspace; empty for a preset. */
  board: string;
}

/** A style of the user's own, as it is being worked on. */
export interface LibraryStyle extends StyleFields {
  id: string;
  preset: string;
  references: string[];
  /** The board that "Save" keeps. */
  board: string;
  /** The newest saved version, 0 if it was never saved. */
  version: number;
  /** Whether it differs from that version. */
  changed: boolean;
}

export const STYLE_REFERENCE_LIMIT = 4;
export const styleOwner = (id: string) => ({ type: "style" as const, id });

export function styleDescription(style: StyleFields & { preset?: string }): string {
  const preset = style.preset ? findPreset(style.preset) : undefined;
  if (preset && preset.prompt === style.prompt.trim()) return preset.description;
  const sentence = (label: string, text: string) =>
    text.trim() ? `${label}: ${text.trim().replace(/\.+$/, "")}.` : "";
  return (
    [sentence("Mood", style.mood), sentence("Colours", style.palette)].filter(Boolean).join(" ") ||
    style.prompt.trim()
  );
}

export const presetSnapshot = (preset: PresetStyle): StyleSnapshot => ({
  styleId: preset.id,
  version: 1,
  name: preset.name,
  description: preset.description,
  prompt: preset.prompt,
  mood: preset.mood,
  palette: preset.palette,
  preset: preset.id,
  references: [],
  board: "",
});

/** A stored copy of a style, or `null` for an empty or damaged value. */
export function parseSnapshot(text: string): StyleSnapshot | null {
  if (!text) return null;
  try {
    const s = JSON.parse(text) as Partial<StyleSnapshot>;
    if (typeof s?.styleId !== "string" || typeof s.prompt !== "string") return null;
    const word = (value: unknown) => (typeof value === "string" ? value : "");
    return {
      styleId: s.styleId,
      version: typeof s.version === "number" ? s.version : 1,
      name: word(s.name),
      description: word(s.description),
      prompt: s.prompt,
      mood: word(s.mood),
      palette: word(s.palette),
      preset: word(s.preset),
      references: Array.isArray(s.references)
        ? s.references.filter((r): r is string => typeof r === "string")
        : [],
      board: word(s.board),
    };
  } catch {
    return null;
  }
}

interface VersionRow extends StyleFields {
  styleId: string;
  number: number;
  preset: string;
  refs: string;
  board: string;
}

const VERSION_COLUMNS =
  "style_id AS styleId, number, name, prompt, mood, palette, preset, refs, board";

const versionSnapshot = (row: VersionRow): StyleSnapshot => ({
  styleId: row.styleId,
  version: row.number,
  name: row.name,
  description: styleDescription(row),
  prompt: row.prompt,
  mood: row.mood,
  palette: row.palette,
  preset: row.preset,
  references: parseList(row.refs),
  board: row.board,
});

async function latestVersion(db: Database, styleId: string): Promise<VersionRow | null> {
  const [row] = await db.select<VersionRow>(
    `SELECT ${VERSION_COLUMNS} FROM style_version WHERE style_id = ? ORDER BY number DESC LIMIT 1`,
    [styleId],
  );
  return row ?? null;
}

async function withDraft(
  db: Database,
  row: StyleFields & { id: string; preset: string },
): Promise<LibraryStyle> {
  const pictures = await listCandidates(db, styleOwner(row.id));
  const references = pictures.filter((p) => p.slot === "reference").map((p) => p.path);
  const board = pictures.find((p) => p.slot === "board" && p.chosen)?.path ?? "";
  const saved = await latestVersion(db, row.id);
  const same =
    saved !== null &&
    (["name", "prompt", "mood", "palette"] as const).every((k) => saved[k] === row[k]) &&
    saved.board === board &&
    JSON.stringify(parseList(saved.refs)) === JSON.stringify(references);
  return { ...row, references, board, version: saved?.number ?? 0, changed: !same };
}

const STYLE_COLUMNS = "id, name, prompt, mood, palette, preset";

export async function listStyles(db: Database): Promise<LibraryStyle[]> {
  const rows = await db.select<StyleFields & { id: string; preset: string }>(
    `SELECT ${STYLE_COLUMNS} FROM style ORDER BY name COLLATE NOCASE, rowid`,
  );
  return Promise.all(rows.map((row) => withDraft(db, row)));
}

export async function getStyle(db: Database, id: string): Promise<LibraryStyle | null> {
  const [row] = await db.select<StyleFields & { id: string; preset: string }>(
    `SELECT ${STYLE_COLUMNS} FROM style WHERE id = ?`,
    [id],
  );
  return row ? withDraft(db, row) : null;
}

export async function addStyle(
  db: Database,
  fields: Partial<StyleFields> = {},
  preset = "",
): Promise<string> {
  const count = (await db.select<{ n: number }>("SELECT COUNT(*) AS n FROM style"))[0].n;
  const id = newId();
  await db.batch([
    {
      sql: "INSERT INTO style (id, name, prompt, mood, palette, preset, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
      params: [
        id,
        fields.name ?? `Style ${count + 1}`,
        fields.prompt ?? "",
        fields.mood ?? "",
        fields.palette ?? "",
        preset,
        new Date().toISOString(),
      ],
    },
  ]);
  return id;
}

/** "Use this style": an editable copy of a preset, ready to be picked. */
export async function copyPreset(db: Database, presetId: string): Promise<string> {
  const preset = findPreset(presetId);
  if (!preset) throw new Error("That style does not exist.");
  const names = new Set(
    (await db.select<{ name: string }>("SELECT name FROM style")).map((r) => r.name),
  );
  let name = `My ${preset.name}`;
  for (let n = 2; names.has(name); n++) name = `My ${preset.name} ${n}`;
  const id = await addStyle(db, { ...preset, name }, preset.id);
  await saveStyleVersion(db, id);
  return id;
}

export async function updateStyle(
  db: Database,
  id: string,
  patch: Partial<StyleFields>,
): Promise<void> {
  const { name, prompt, mood, palette } = patch;
  const statement = updateStatement("style", id, { name, prompt, mood, palette });
  if (statement) await db.batch([statement]);
}

/** "Save": keeps the style as a new version. Nothing to do if it has not changed. Returns the version's number. */
export async function saveStyleVersion(db: Database, id: string): Promise<number> {
  const style = await getStyle(db, id);
  if (!style) throw new Error("That style no longer exists.");
  if (!style.name.trim()) throw new Error("Give the style a name first.");
  if (!style.prompt.trim()) throw new Error("Describe the style first.");
  if (!style.changed) return style.version;
  const number = style.version + 1;
  await db.batch([
    {
      sql: `INSERT INTO style_version (id, style_id, number, name, prompt, mood, palette, preset, refs, board, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      params: [
        newId(),
        id,
        number,
        style.name,
        style.prompt,
        style.mood,
        style.palette,
        style.preset,
        JSON.stringify(style.references),
        style.board,
        new Date().toISOString(),
      ],
    },
  ]);
  return number;
}

export async function addStyleReference(
  library: Workspace,
  id: string,
  sourcePath: string,
): Promise<void> {
  const style = await getStyle(library.db, id);
  if (!style) throw new Error("That style no longer exists.");
  if (style.references.length >= STYLE_REFERENCE_LIMIT) {
    throw new Error(`A style takes at most ${STYLE_REFERENCE_LIMIT} reference pictures.`);
  }
  await uploadCandidate(library, styleOwner(id), sourcePath, { slot: "reference" });
}

/** Projects and actors that use the style keep their copies. */
export async function deleteStyle(library: Workspace, id: string): Promise<void> {
  const versions = await library.db.select<{ refs: string; board: string }>(
    "SELECT refs, board FROM style_version WHERE style_id = ?",
    [id],
  );
  await library.db.batch([{ sql: "DELETE FROM style WHERE id = ?", params: [id] }]);
  await removeCandidatesOf(library, styleOwner(id));
  await removeUnreferenced(
    library,
    versions.flatMap((v) => [v.board, ...parseList(v.refs)]),
  );
}

/** The newest saved version of a style or a preset; `null` if there is none. */
export async function latestSnapshot(db: Database, styleId: string): Promise<StyleSnapshot | null> {
  const preset = findPreset(styleId);
  if (preset) return presetSnapshot(preset);
  const row = await latestVersion(db, styleId);
  return row && versionSnapshot(row);
}

/** Everything a style can be picked from: the presets, then the user's saved styles. */
export async function listStyleOptions(db: Database): Promise<StyleSnapshot[]> {
  const rows = await db.select<VersionRow>(
    `SELECT ${VERSION_COLUMNS} FROM style_version v
      WHERE number = (SELECT MAX(number) FROM style_version w WHERE w.style_id = v.style_id)
      ORDER BY name COLLATE NOCASE`,
  );
  return [...PRESET_STYLES.map(presetSnapshot), ...rows.map(versionSnapshot)];
}
