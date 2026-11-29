// The actors of the studio library. A tile shows the cover picture, the name, age and gender, and whether the actor
// is approved; everything else is on the actor's page.

import { Button } from "@seconddawn/ui";
import { useLibrary } from "../../app/context.ts";
import { useQuery } from "../../app/hooks.ts";
import { Empty, PageHeader, Picture } from "../../components/common.tsx";
import { Mascot } from "../../components/Mascot.tsx";
import { ageGenderLabel } from "../../data/identity.ts";
import { addActor, listActors } from "../../data/repo/actors.ts";

export function Actors() {
  const { library, navigate, run } = useLibrary();
  const { data: actors } = useQuery(() => listActors(library.db), [library]);
  if (!actors) return null;

  const create = async () => {
    const actorId = await run(() => addActor(library.db));
    if (actorId) navigate({ screen: "actor", actorId });
  };
  const newButton = (
    <Button variant="primary" onClick={() => void create()}>
      New actor
    </Button>
  );

  return (
    <div className="page">
      <PageHeader title="Actors" hint="Faces you can cast in any project.">
        {actors.length > 0 && newButton}
      </PageHeader>
      {actors.length === 0 ? (
        <Empty line="No actors yet. An actor is a face you can cast." action={newButton} />
      ) : (
        <div className="actor-grid">
          {actors.map((actor) => {
            const shown = actor.approved ?? actor.latest;
            return (
              <button
                key={actor.id}
                type="button"
                className="actor-tile"
                onClick={() => navigate({ screen: "actor", actorId: actor.id })}
              >
                <span className="actor-tile__cover">
                  {actor.coverPath ? (
                    <Picture root={library.root} path={actor.coverPath} alt="" />
                  ) : (
                    <Mascot size={56} />
                  )}
                </span>
                <span className="actor-tile__body">
                  <strong>{actor.name}</strong>
                  <span className="chip">{ageGenderLabel(shown)}</span>
                  {actor.fromPhoto && <span className="chip">From a real photo</span>}
                  <span className={actor.approved ? "badge badge--locked" : "badge"}>
                    {actor.approved ? "Approved" : "Draft"}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
