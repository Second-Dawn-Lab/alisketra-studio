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

export const PROJECT_MIGRATIONS = [PROJECT_V1];
export const LIBRARY_MIGRATIONS = [LIBRARY_V1];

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
export async function migrate(db: Database, migrations: string[][]): Promise<void> {
  const current = await readSchemaVersion(db);
  if (current > migrations.length) {
    throw new SchemaError(
      "This project was made with a newer version of Alisketra Studio. Update the app to open it.",
    );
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
