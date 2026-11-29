// Database schemas and migrations. Every database stores its schema_version in the `meta` table.
// To change a schema, append a new step; never edit a released one.

import type { Database, Statement } from "./database.ts";

const META = "CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)";

const PROJECT_V1: string[] = [
  `CREATE TABLE project (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, kind TEXT NOT NULL, platform TEXT NOT NULL,
    target_minutes REAL NOT NULL, cover_color TEXT NOT NULL, created_at TEXT NOT NULL)`,
  `CREATE TABLE season (
    id TEXT PRIMARY KEY, number INTEGER NOT NULL, title TEXT NOT NULL, story TEXT NOT NULL DEFAULT '')`,
  `CREATE TABLE episode (
    id TEXT PRIMARY KEY, season_id TEXT REFERENCES season(id) ON DELETE CASCADE, title TEXT NOT NULL,
    summary TEXT NOT NULL DEFAULT '', target_minutes REAL NOT NULL, status TEXT NOT NULL DEFAULT 'outline',
    position INTEGER NOT NULL)`,
  `CREATE TABLE episode_story (
    episode_id TEXT PRIMARY KEY REFERENCES episode(id) ON DELETE CASCADE, text TEXT NOT NULL DEFAULT '')`,
  `CREATE TABLE place (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, facts TEXT NOT NULL DEFAULT '', position INTEGER NOT NULL)`,
  `CREATE TABLE place_image (
    id TEXT PRIMARY KEY, place_id TEXT NOT NULL REFERENCES place(id) ON DELETE CASCADE, path TEXT NOT NULL,
    position INTEGER NOT NULL)`,
  `CREATE TABLE script_scene (
    id TEXT PRIMARY KEY, episode_id TEXT NOT NULL REFERENCES episode(id) ON DELETE CASCADE,
    position INTEGER NOT NULL, title TEXT NOT NULL, place_id TEXT REFERENCES place(id) ON DELETE SET NULL,
    lines TEXT NOT NULL DEFAULT '')`,
  `CREATE TABLE scene (
    id TEXT PRIMARY KEY, episode_id TEXT NOT NULL REFERENCES episode(id) ON DELETE CASCADE,
    position INTEGER NOT NULL, title TEXT NOT NULL, place_id TEXT REFERENCES place(id) ON DELETE SET NULL)`,
  `CREATE TABLE shot (
    id TEXT PRIMARY KEY, scene_id TEXT NOT NULL REFERENCES scene(id) ON DELETE CASCADE,
    position INTEGER NOT NULL, camera TEXT NOT NULL, narration_line TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'not_made', image_path TEXT)`,
  // A copy of the global actors this project uses, so an exported project carries its cast with it.
  `CREATE TABLE actor (id TEXT PRIMARY KEY, name TEXT NOT NULL, notes TEXT NOT NULL DEFAULT '')`,
  `CREATE TABLE actor_image (
    id TEXT PRIMARY KEY, actor_id TEXT NOT NULL REFERENCES actor(id) ON DELETE CASCADE, path TEXT NOT NULL,
    position INTEGER NOT NULL)`,
  `CREATE TABLE character (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, actor_id TEXT, position INTEGER NOT NULL)`,
  `CREATE TABLE shot_character (
    shot_id TEXT NOT NULL REFERENCES shot(id) ON DELETE CASCADE,
    character_id TEXT NOT NULL REFERENCES character(id) ON DELETE CASCADE,
    PRIMARY KEY (shot_id, character_id))`,
  `CREATE TABLE bible_fact (
    id TEXT PRIMARY KEY, fact TEXT NOT NULL DEFAULT '', known_by TEXT NOT NULL DEFAULT '', from_episode INTEGER,
    position INTEGER NOT NULL)`,
  "CREATE INDEX episode_order ON episode(season_id, position)",
  "CREATE INDEX script_scene_order ON script_scene(episode_id, position)",
  "CREATE INDEX scene_order ON scene(episode_id, position)",
  "CREATE INDEX shot_order ON shot(scene_id, position)",
];

const LIBRARY_V1: string[] = [
  `CREATE TABLE actor (id TEXT PRIMARY KEY, name TEXT NOT NULL, notes TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL)`,
  `CREATE TABLE actor_image (
    id TEXT PRIMARY KEY, actor_id TEXT NOT NULL REFERENCES actor(id) ON DELETE CASCADE, path TEXT NOT NULL,
    position INTEGER NOT NULL)`,
  // Actors the user deleted: opening an older project must not bring them back.
  "CREATE TABLE deleted_actor (id TEXT PRIMARY KEY)",
];

// v2 (app 0.2): pictures remember what made them, assets choose from candidates, and the project has a style.
const IMAGE_TABLES = [
  `CREATE TABLE image (
    id TEXT PRIMARY KEY, path TEXT NOT NULL, origin TEXT NOT NULL, prompt TEXT NOT NULL DEFAULT '', seed INTEGER,
    model TEXT NOT NULL DEFAULT '', workflow TEXT NOT NULL DEFAULT '', workflow_version INTEGER,
    refs TEXT NOT NULL DEFAULT '[]', seconds REAL, created_at TEXT NOT NULL)`,
  `CREATE TABLE candidate (
    id TEXT PRIMARY KEY, owner_type TEXT NOT NULL, owner_id TEXT NOT NULL,
    image_id TEXT NOT NULL REFERENCES image(id) ON DELETE CASCADE)`,
  "CREATE INDEX candidate_owner ON candidate(owner_type, owner_id)",
];

const ACTOR_LOOK = "ALTER TABLE actor ADD COLUMN look TEXT NOT NULL DEFAULT ''";

const PROJECT_V2: string[] = [
  ...IMAGE_TABLES,
  `CREATE TABLE style (
    id TEXT PRIMARY KEY, number INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'draft',
    name TEXT NOT NULL DEFAULT '', prompt TEXT NOT NULL DEFAULT '', mood TEXT NOT NULL DEFAULT '',
    palette TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, approved_at TEXT)`,
  ACTOR_LOOK,
];

const LIBRARY_V2: string[] = [...IMAGE_TABLES, ACTOR_LOOK];

// v3 (app 0.2): styles are a library of their own and a project picks one; actors have an identity, versions and a
// photoshoot; characters have a wardrobe.
const ACTORS_V3 = [
  "ALTER TABLE actor ADD COLUMN cover_image_id TEXT",
  `CREATE TABLE actor_version (
    id TEXT PRIMARY KEY, actor_id TEXT NOT NULL REFERENCES actor(id) ON DELETE CASCADE, number INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'draft', age TEXT NOT NULL DEFAULT 'adult', gender TEXT NOT NULL DEFAULT 'unspecified',
    body TEXT NOT NULL DEFAULT 'unspecified', height TEXT NOT NULL DEFAULT 'average', face TEXT NOT NULL DEFAULT '',
    style TEXT NOT NULL DEFAULT '', reference_mode TEXT NOT NULL DEFAULT 'inspiration', created_at TEXT NOT NULL,
    approved_at TEXT)`,
  "CREATE INDEX actor_version_actor ON actor_version(actor_id, number)",
  "ALTER TABLE image ADD COLUMN engine TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE image ADD COLUMN model_label TEXT NOT NULL DEFAULT ''",
  "UPDATE image SET engine = 'comfyui', model_label = 'Qwen-Image-Edit' WHERE origin = 'generated'",
  "ALTER TABLE candidate ADD COLUMN slot TEXT NOT NULL DEFAULT 'candidate'",
  "ALTER TABLE candidate ADD COLUMN chosen INTEGER NOT NULL DEFAULT 0",
  "ALTER TABLE candidate ADD COLUMN mark TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE candidate ADD COLUMN context TEXT NOT NULL DEFAULT ''",
  "CREATE INDEX image_path ON image(path)",
  // What was known about an actor so far becomes version 1 of it, still a draft.
  `INSERT INTO actor_version (id, actor_id, number, status, face, created_at)
    SELECT 'v1-' || id, id, 1, 'draft', look, '' FROM actor`,
  "UPDATE candidate SET owner_type = 'actor_version', owner_id = 'v1-' || owner_id WHERE owner_type = 'actor'",
  // Pictures added by hand before become uploaded candidates; the first one is the cover.
  `INSERT INTO image (id, path, origin, created_at) SELECT 'ai-' || id, path, 'upload', '' FROM actor_image`,
  `INSERT INTO candidate (id, owner_type, owner_id, image_id)
    SELECT 'aic-' || id, 'actor_version', 'v1-' || actor_id, 'ai-' || id FROM actor_image ORDER BY position, rowid`,
  `UPDATE actor SET cover_image_id = (SELECT 'ai-' || i.id FROM actor_image i WHERE i.actor_id = actor.id
    ORDER BY i.position, i.rowid LIMIT 1)`,
  "DELETE FROM actor_image",
];

const PROJECT_V3: string[] = [
  ...ACTORS_V3,
  // The style this project's scenes are drawn in: a copy of one version of a library style.
  `CREATE TABLE project_style (
    id INTEGER PRIMARY KEY CHECK (id = 1), style_id TEXT NOT NULL, version INTEGER NOT NULL, name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '', prompt TEXT NOT NULL DEFAULT '', mood TEXT NOT NULL DEFAULT '',
    palette TEXT NOT NULL DEFAULT '', preset TEXT NOT NULL DEFAULT '', refs TEXT NOT NULL DEFAULT '[]',
    board TEXT NOT NULL DEFAULT '', picked_at TEXT NOT NULL)`,
  "ALTER TABLE character ADD COLUMN wardrobe TEXT NOT NULL DEFAULT ''",
];

const LIBRARY_V3: string[] = [
  ...ACTORS_V3,
  // The style as it is being worked on; every "Save" copies it into a version.
  `CREATE TABLE style (
    id TEXT PRIMARY KEY, name TEXT NOT NULL DEFAULT '', prompt TEXT NOT NULL DEFAULT '', mood TEXT NOT NULL DEFAULT '',
    palette TEXT NOT NULL DEFAULT '', preset TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL)`,
  `CREATE TABLE style_version (
    id TEXT PRIMARY KEY, style_id TEXT NOT NULL REFERENCES style(id) ON DELETE CASCADE, number INTEGER NOT NULL,
    name TEXT NOT NULL, prompt TEXT NOT NULL, mood TEXT NOT NULL DEFAULT '', palette TEXT NOT NULL DEFAULT '',
    preset TEXT NOT NULL DEFAULT '', refs TEXT NOT NULL DEFAULT '[]', board TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL)`,
];

// v4: what an actor must always have.
const ACTOR_FEATURES = "ALTER TABLE actor_version ADD COLUMN features TEXT NOT NULL DEFAULT ''";

// v5: actors are adults; they wear a chosen outfit in the photoshoot; one made from a real photo is marked for good.
const CHILD_AGES = "('baby', 'toddler', 'child', 'teen')";
const ACTOR_SAFETY = [
  "ALTER TABLE actor ADD COLUMN from_photo INTEGER NOT NULL DEFAULT 0",
  // Kept, so that what was once made as a child is known when it is drawn again.
  "ALTER TABLE actor ADD COLUMN was_minor INTEGER NOT NULL DEFAULT 0",
  "ALTER TABLE actor_version ADD COLUMN outfit TEXT NOT NULL DEFAULT 'grey'",
  "ALTER TABLE actor_version ADD COLUMN outfit_text TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE actor_version ADD COLUMN likeness TEXT NOT NULL DEFAULT 'balanced'",
  `UPDATE actor SET was_minor = 1
    WHERE id IN (SELECT actor_id FROM actor_version WHERE age IN ${CHILD_AGES})`,
  `UPDATE actor_version SET age = 'young-adult' WHERE age IN ${CHILD_AGES}`,
  // Anyone a photo was uploaded for, or whose candidates were drawn looking at pictures.
  `UPDATE actor SET from_photo = 1 WHERE id IN (
    SELECT v.actor_id FROM actor_version v
      JOIN candidate c ON c.owner_type = 'actor_version' AND c.owner_id = v.id
      JOIN image i ON i.id = c.image_id
     WHERE c.slot = 'reference' OR (c.slot = 'candidate' AND i.workflow = 'sheet'))`,
];
// When the user last confirmed that a photo may be used. In the library only: it never leaves this computer.
const PHOTO_CONSENT = "ALTER TABLE actor ADD COLUMN photo_consent_at TEXT";

// v6: two likeness levels instead of three. "light" was never stored by the app, only named.
const TWO_LIKENESSES = [
  `UPDATE actor_version SET likeness = 'stylised' WHERE likeness = 'light'`,
  `UPDATE actor_version SET likeness = 'close' WHERE likeness <> 'stylised'`,
];

export const PROJECT_MIGRATIONS = [
  PROJECT_V1,
  PROJECT_V2,
  PROJECT_V3,
  [ACTOR_FEATURES],
  ACTOR_SAFETY,
  TWO_LIKENESSES,
];
export const LIBRARY_MIGRATIONS = [
  LIBRARY_V1,
  LIBRARY_V2,
  LIBRARY_V3,
  [ACTOR_FEATURES],
  [...ACTOR_SAFETY, PHOTO_CONSENT],
  TWO_LIKENESSES,
];

export const PROJECT_SCHEMA_VERSION = PROJECT_MIGRATIONS.length;

export class SchemaError extends Error {}

export async function readSchemaVersion(db: Database): Promise<number> {
  const tables = await db.select(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'meta'",
  );
  if (tables.length === 0) return 0;
  const rows = await db.select<{ value: string }>(
    "SELECT value FROM meta WHERE key = 'schema_version'",
  );
  const version = Number(rows[0]?.value ?? 0);
  return Number.isInteger(version) && version > 0 ? version : 0;
}

/** Brings a database up to date. Refuses databases written by a newer version of the app. */
export async function migrate(
  db: Database,
  migrations: string[][],
  backupName?: string,
): Promise<void> {
  const current = await readSchemaVersion(db);
  if (current > migrations.length) {
    throw new SchemaError(
      "This project was made with a newer version of Alisketra Studio. Update the app to open it.",
    );
  }
  // An older app cannot read an upgraded database, so the file as it was is kept next to it.
  if (backupName && current > 0 && current < migrations.length) {
    await db.backup(`${backupName}.v${current}-backup.db`);
  }
  for (let version = current; version < migrations.length; version++) {
    const statements: Statement[] = [{ sql: META }, ...migrations[version].map((sql) => ({ sql }))];
    statements.push({
      sql: "INSERT OR REPLACE INTO meta (key, value) VALUES ('schema_version', ?)",
      params: [String(version + 1)],
    });
    await db.batch(statements);
  }
}
