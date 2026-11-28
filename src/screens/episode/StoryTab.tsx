import { Button } from "@seconddawn/ui";
import { useState } from "react";
import { useProject } from "../../app/context.ts";
import { useQuery } from "../../app/hooks.ts";
import { DraftArea } from "../../components/common.tsx";
import { getStory, setStory, updateEpisode } from "../../data/repo/episodes.ts";
import { statusLabel } from "../../data/status.ts";
import type { EpisodeOverview } from "../../data/types.ts";
import { MINUTE_CHOICES, targetShots, targetWords, wordCount } from "../../data/wizard.ts";

export function StoryTab({ episode }: { episode: EpisodeOverview }) {
  const { db, navigate, run } = useProject();
  const { data: story } = useQuery(() => getStory(db, episode.id), [db, episode.id]);
  // Counts what is typed, before it is saved.
  const [typed, setTyped] = useState<number | null>(null);
  if (story === undefined) return null;
  const minutes = MINUTE_CHOICES.includes(episode.targetMinutes)
    ? MINUTE_CHOICES
    : [...MINUTE_CHOICES, episode.targetMinutes].sort((a, b) => a - b);

  return (
    <div className="story-tab">
      <DraftArea
        className="reading reading--large story-tab__editor"
        aria-label="Episode story"
        saveKey={`story:${episode.id}`}
        value={story}
        save={(text) => setStory(db, episode.id, text)}
        onInput={(e) => setTyped(wordCount(e.currentTarget.value))}
        placeholder="What happens in this episode? Write it as a short story."
        grow
      />
      <aside className="panel brief">
        <h2>Episode brief</h2>
        <label className="field">
          <span className="field__label">In one or two sentences</span>
          <DraftArea
            saveKey={`summary:${episode.id}`}
            value={episode.summary}
            save={(summary) => updateEpisode(db, episode.id, { summary })}
            placeholder="What changes in this episode?"
            rows={3}
            grow
          />
        </label>
        <label className="field">
          <span className="field__label">Length</span>
          <select
            className="dw-select"
            value={episode.targetMinutes}
            onChange={(e) => {
              const targetMinutes = Number(e.target.value);
              void run(() => updateEpisode(db, episode.id, { targetMinutes }));
            }}
          >
            {minutes.map((m) => (
              <option key={m} value={m}>
                {m} min
              </option>
            ))}
          </select>
        </label>
        <p className="muted">
          About {targetShots(episode.targetMinutes)} shots and {targetWords(episode.targetMinutes)}{" "}
          narration words.
          <br />
          Story so far: {typed ?? wordCount(story)} words.
        </p>
        <p>
          <span className="chip">{statusLabel(episode)}</span>
        </p>
        <Button
          variant="primary"
          onClick={() => navigate({ screen: "episode", episodeId: episode.id, tab: "script" })}
        >
          Next: Script →
        </Button>
      </aside>
    </div>
  );
}
