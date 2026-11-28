import type { Database, Statement, Workspace } from "../database.ts";
import { deriveStatus } from "../status.ts";
import type { EpisodeOverview, EpisodeStatus, Project, Season } from "../types.ts";
import { newId, nextPosition, positionStatements, reposition, updateStatement } from "../util.ts";
import { removeUnreferenced } from "./assets.ts";

export async function getProject(db: Database): Promise<Project> {
  const rows = await db.select<Project>(
    `SELECT id, name, kind, platform, target_minutes AS targetMinutes, cover_color AS coverColor,
       created_at AS createdAt FROM project LIMIT 1`,
  );
  if (!rows[0]) throw new Error("This file does not contain a project.");
  return rows[0];
}

export async function getSeason(db: Database): Promise<Season | null> {
  const rows = await db.select<Season>(
    "SELECT id, number, title, story FROM season ORDER BY number LIMIT 1",
  );
  return rows[0] ?? null;
}

export async function setSeasonStory(db: Database, seasonId: string, story: string): Promise<void> {
  await db.batch([{ sql: "UPDATE season SET story = ? WHERE id = ?", params: [story, seasonId] }]);
}

const OVERVIEW = `
  SELECT e.id, e.season_id AS seasonId, e.title, e.summary, e.target_minutes AS targetMinutes, e.status, e.position,
    EXISTS(SELECT 1 FROM episode_story s WHERE s.episode_id = e.id AND trim(s.text, ' ' || char(9, 10, 13)) <> '') AS hasStory,
    (SELECT COUNT(*) FROM script_scene c WHERE c.episode_id = e.id AND trim(c.lines, ' ' || char(9, 10, 13)) <> '') AS scriptLineScenes,
    (SELECT COUNT(*) FROM shot h JOIN scene n ON n.id = h.scene_id WHERE n.episode_id = e.id) AS shotCount,
    (SELECT COUNT(*) FROM shot h JOIN scene n ON n.id = h.scene_id
       WHERE n.episode_id = e.id AND h.status = 'ready') AS readyShots
  FROM episode e`;

type OverviewRow = Omit<EpisodeOverview, "hasStory"> & { hasStory: number };
const toOverview = (r: OverviewRow): EpisodeOverview => ({ ...r, hasStory: r.hasStory === 1 });

export async function listEpisodes(db: Database): Promise<EpisodeOverview[]> {
  return (await db.select<OverviewRow>(`${OVERVIEW} ORDER BY e.position, e.rowid`)).map(toOverview);
}

export async function getEpisode(db: Database, id: string): Promise<EpisodeOverview | null> {
  const rows = await db.select<OverviewRow>(`${OVERVIEW} WHERE e.id = ?`, [id]);
  return rows[0] ? toOverview(rows[0]) : null;
}

export function insertEpisodeStatement(e: {
  id: string;
  seasonId: string | null;
  title: string;
  summary?: string;
  targetMinutes: number;
  status?: EpisodeStatus;
  position: number;
}): Statement {
  return {
    sql: `INSERT INTO episode (id, season_id, title, summary, target_minutes, status, position)
          VALUES (?, ?, ?, ?, ?, ?, ?)`,
    params: [
      e.id,
      e.seasonId,
      e.title,
      e.summary ?? "",
      e.targetMinutes,
      e.status ?? "outline",
      e.position,
    ],
  };
}

export async function addEpisode(db: Database): Promise<string> {
  const [project, season] = await Promise.all([getProject(db), getSeason(db)]);
  const position = await nextPosition(db, "episode");
  const id = newId();
  await db.batch([
    insertEpisodeStatement({
      id,
      seasonId: season?.id ?? null,
      title: `Episode ${position + 1}`,
      targetMinutes: project.targetMinutes,
      position,
    }),
  ]);
  return id;
}

export async function updateEpisode(
  db: Database,
  id: string,
  patch: { title?: string; summary?: string; targetMinutes?: number },
): Promise<void> {
  const statement = updateStatement("episode", id, {
    title: patch.title,
    summary: patch.summary,
    target_minutes: patch.targetMinutes,
  });
  if (statement) await db.batch([statement]);
}

export const moveEpisode = (db: Database, id: string, toIndex: number): Promise<void> =>
  reposition(db, "episode", id, toIndex);

export async function deleteEpisode(ws: Workspace, id: string): Promise<void> {
  const images = await ws.db.select<{ path: string }>(
    `SELECT h.image_path AS path FROM shot h JOIN scene n ON n.id = h.scene_id
       WHERE n.episode_id = ? AND h.image_path IS NOT NULL`,
    [id],
  );
  const rows = await ws.db.select<{ id: string }>(
    "SELECT id FROM episode WHERE id <> ? ORDER BY position, rowid",
    [id],
  );
  await ws.db.batch([
    { sql: "DELETE FROM episode WHERE id = ?", params: [id] },
    ...positionStatements(
      "episode",
      rows.map((r) => r.id),
    ),
  ]);
  await removeUnreferenced(
    ws,
    images.map((i) => i.path),
  );
}

export async function getStory(db: Database, episodeId: string): Promise<string> {
  const rows = await db.select<{ text: string }>(
    "SELECT text FROM episode_story WHERE episode_id = ?",
    [episodeId],
  );
  return rows[0]?.text ?? "";
}

export async function setStory(db: Database, episodeId: string, text: string): Promise<void> {
  await db.batch([
    {
      sql: `INSERT INTO episode_story (episode_id, text) VALUES (?, ?)
            ON CONFLICT(episode_id) DO UPDATE SET text = excluded.text`,
      params: [episodeId, text],
    },
  ]);
  await refreshStatus(db, episodeId);
}

/** Brings the stored status in line with the content (a "done" episode stays done). */
export async function refreshStatus(db: Database, episodeId: string): Promise<void> {
  const episode = await getEpisode(db, episodeId);
  if (!episode) return;
  const status = deriveStatus(episode);
  if (status !== episode.status) {
    await db.batch([
      { sql: "UPDATE episode SET status = ? WHERE id = ?", params: [status, episodeId] },
    ]);
  }
}

export async function setDone(db: Database, episodeId: string, done: boolean): Promise<void> {
  await db.batch([
    {
      sql: "UPDATE episode SET status = ? WHERE id = ?",
      params: [done ? "done" : "outline", episodeId],
    },
  ]);
  if (!done) await refreshStatus(db, episodeId);
}
