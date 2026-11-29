// Asked when a changed picture becomes the master, or the master picture is edited: do the outfit's words still fit?

import { Button, Dialog } from "@seconddawn/ui";
import { useState } from "react";

export function OutfitDialog(props: {
  /** What the outfit is now, as shown to the user. */
  current: string;
  /** What the new words could be. */
  words: string;
  /** `{ words }` to update, `{}` to keep the outfit, `null` when closed without an answer. */
  onAnswer: (answer: { words?: string } | null) => void;
}) {
  const [words, setWords] = useState(props.words);
  const update = () => words.trim() && props.onAnswer({ words });
  return (
    <Dialog
      open
      title="Update the outfit?"
      onClose={() => props.onAnswer(null)}
      footer={
        <>
          <Button onClick={() => props.onAnswer({})}>Keep ‘{props.current}’</Button>
          <Button variant="primary" disabled={!words.trim()} onClick={update}>
            Update outfit
          </Button>
        </>
      }
    >
      <div className="redo">
        <p>This picture may show a different outfit than ‘{props.current}’. Update the outfit?</p>
        <input
          type="text"
          aria-label="New outfit"
          autoFocus
          value={words}
          onChange={(e) => setWords(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing) update();
          }}
        />
      </div>
    </Dialog>
  );
}
