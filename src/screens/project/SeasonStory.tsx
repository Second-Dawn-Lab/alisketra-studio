import { Button } from "@seconddawn/ui";
import { useProject } from "../../app/context.ts";
import { useQuery } from "../../app/hooks.ts";
import { DraftArea, PageHeader } from "../../components/common.tsx";
import { getSeason, setSeasonStory } from "../../data/repo/episodes.ts";
import { FieldName } from "../../components/Info.tsx";

export function SeasonStory() {
  const { db, navigate } = useProject();
  const { data: season } = useQuery(() => getSeason(db), [db]);
  if (!season) return null;

  return (
    <div className="page page--reading">
      <PageHeader title="Season story" hint="The big picture that connects every episode.">
        <Button variant="primary" onClick={() => navigate({ screen: "season" })}>
          Back to episodes
        </Button>
      </PageHeader>
      <FieldName hint="season.story">Season story</FieldName>
      <DraftArea
        key={season.id}
        className="reading reading--large"
        aria-label="Season story"
        saveKey={`season:${season.id}`}
        value={season.story}
        save={(story) => setSeasonStory(db, season.id, story)}
        placeholder="What happens over the season? Who changes, and how does it end?"
        grow
        autoFocus={!season.story}
      />
    </div>
  );
}
