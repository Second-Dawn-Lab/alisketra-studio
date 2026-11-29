// Story bible: what is true in this story, who knows it, and from which episode.

import { Button } from "@seconddawn/ui";
import { useProject } from "../../app/context.ts";
import { useQuery } from "../../app/hooks.ts";
import { DraftArea, Empty, PageHeader } from "../../components/common.tsx";
import { addFact, deleteFact, listFacts, updateFact } from "../../data/repo/bible.ts";
import { listEpisodes } from "../../data/repo/episodes.ts";
import type { BibleFact } from "../../data/types.ts";
import { hasSeasons } from "../../data/wizard.ts";
import { Info } from "../../components/Info.tsx";

export function Bible() {
  const { project, db, run, confirm } = useProject();
  const { data: facts } = useQuery(() => listFacts(db), [db]);
  const { data: episodes } = useQuery(() => listEpisodes(db), [db]);
  if (!facts || !episodes) return null;
  const seasons = hasSeasons(project.kind);
  // A fact may point at an episode that has since been deleted: keep it selectable.
  const highest = Math.max(episodes.length, ...facts.map((f) => f.fromEpisode ?? 0));

  const add = () => void run(() => addFact(db));
  const remove = async (fact: BibleFact) => {
    const yes = await confirm({
      title: "Delete this fact?",
      message: fact.fact || "The empty row is removed.",
      confirmLabel: "Delete fact",
    });
    if (yes) await run(() => deleteFact(db, fact.id));
  };

  return (
    <div className="page">
      <PageHeader title="Story bible" hint="What is true in this story, and who knows it.">
        {facts.length > 0 && (
          <Button variant="primary" onClick={add}>
            Add fact
          </Button>
        )}
      </PageHeader>

      {facts.length === 0 ? (
        <Empty
          line="No facts yet. Write down what must stay true."
          action={
            <Button variant="primary" onClick={add}>
              Add fact
            </Button>
          }
        />
      ) : (
        <div className="panel table-wrap">
          <table className="bible">
            <thead>
              <tr>
                <th>
                  Fact <Info hint="bible.fact" />
                </th>
                <th>
                  Who knows <Info hint="bible.knownBy" />
                </th>
                {seasons && (
                  <th>
                    From episode <Info hint="bible.from" />
                  </th>
                )}
                <th aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {facts.map((fact) => (
                <tr key={fact.id}>
                  <td>
                    <DraftArea
                      aria-label="Fact"
                      rows={1}
                      grow
                      saveKey={`fact:${fact.id}`}
                      value={fact.fact}
                      save={(value) => updateFact(db, fact.id, { fact: value })}
                      placeholder="The last bus stopped running years ago"
                    />
                  </td>
                  <td>
                    <DraftArea
                      aria-label="Who knows"
                      rows={1}
                      grow
                      saveKey={`fact-who:${fact.id}`}
                      value={fact.knownBy}
                      save={(knownBy) => updateFact(db, fact.id, { knownBy })}
                      placeholder="Everyone"
                    />
                  </td>
                  {seasons && (
                    <td>
                      <select
                        className="dw-select dw-select--small"
                        aria-label="From episode"
                        value={fact.fromEpisode ?? ""}
                        onChange={(e) => {
                          const fromEpisode = e.target.value ? Number(e.target.value) : null;
                          void run(() => updateFact(db, fact.id, { fromEpisode }));
                        }}
                      >
                        <option value="">Always</option>
                        {Array.from({ length: highest }, (_, i) => (
                          <option key={i + 1} value={i + 1}>
                            Ep {i + 1}
                          </option>
                        ))}
                      </select>
                    </td>
                  )}
                  <td>
                    <button
                      type="button"
                      className="link-button danger-text"
                      onClick={() => void remove(fact)}
                    >
                      Delete
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
