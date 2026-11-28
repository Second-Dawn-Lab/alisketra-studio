// Voice and Preview have no engine yet.

import { Button } from "@seconddawn/ui";
import { useProject } from "../../app/context.ts";
import { Empty } from "../../components/common.tsx";

const TEXT = {
  voice: "No voices yet. Narration arrives when a voice engine is connected.",
  preview: "Nothing to play yet. Preview will play your shots with the narration.",
};

export function Placeholder({ tab, episodeId }: { tab: "voice" | "preview"; episodeId: string }) {
  const { navigate } = useProject();
  return (
    <Empty
      line={TEXT[tab]}
      action={
        <Button
          variant="primary"
          onClick={() => navigate({ screen: "episode", episodeId, tab: "storyboard" })}
        >
          Back to the storyboard
        </Button>
      }
    />
  );
}
