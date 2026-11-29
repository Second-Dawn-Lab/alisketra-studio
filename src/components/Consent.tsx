// Asked before a photo of a real person is used: both boxes, or nothing. The terms are a placeholder for now.

import { Button, Dialog } from "@seconddawn/ui";
import { useState } from "react";

const STATEMENTS = [
  "I confirm that this is a photo of me, or of someone who has agreed to this.",
  "I understand that I’m responsible for how I use this actor.",
];

export function ConsentDialog(props: { onAnswer: (agreed: boolean) => void }) {
  const [ticked, setTicked] = useState(() => STATEMENTS.map(() => false));
  const [terms, setTerms] = useState(false);
  const agreed = ticked.every(Boolean);

  if (terms) {
    return (
      <Dialog
        open
        title="Terms of use"
        onClose={() => setTerms(false)}
        footer={
          <Button variant="primary" autoFocus onClick={() => setTerms(false)}>
            Back
          </Button>
        }
      >
        <p>
          This page is a placeholder. The full terms and conditions will be added before the app is
          released.
        </p>
      </Dialog>
    );
  }

  return (
    <Dialog
      open
      title="Before you continue."
      onClose={() => props.onAnswer(false)}
      footer={
        <>
          <Button autoFocus onClick={() => props.onAnswer(false)}>
            Cancel
          </Button>
          <Button variant="primary" disabled={!agreed} onClick={() => props.onAnswer(true)}>
            Continue
          </Button>
        </>
      }
    >
      <div className="consent">
        <p>You’re about to turn a photo of a real person into an actor.</p>
        {STATEMENTS.map((statement, i) => (
          <label key={statement}>
            <input
              type="checkbox"
              checked={ticked[i]}
              onChange={(e) => setTicked(ticked.map((v, j) => (j === i ? e.target.checked : v)))}
            />
            <span>{statement}</span>
          </label>
        ))}
        <button type="button" className="link-button" onClick={() => setTerms(true)}>
          Terms of use
        </button>
      </div>
    </Dialog>
  );
}
