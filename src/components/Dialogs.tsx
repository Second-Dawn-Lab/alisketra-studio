// The app's dialogs: a question with a few answers (confirming a delete is one), and the export format.

import { Button, Dialog, RadioGroup } from "@seconddawn/ui";
import { useState } from "react";
import { DEFAULT_EXPORT_FORMAT, EXPORT_FORMATS, type ExportFormat } from "../data/exportFormats.ts";
import { Info } from "./Info.tsx";

export interface Choice {
  value: string;
  label: string;
  tone?: "primary" | "delete";
}

export interface Question {
  title: string;
  message: string;
  /** The first one is the way out. */
  choices: Choice[];
}

/** Closing the dialog without picking an answer answers `null`. */
export function QuestionDialog(props: {
  question: Question;
  onAnswer: (value: string | null) => void;
}) {
  const { question, onAnswer } = props;
  // The suggested answer takes the keyboard; where one answer deletes, that is the way out.
  const focused = question.choices.find((c) => c.tone === "primary") ?? question.choices[0];
  return (
    <Dialog
      open
      title={question.title}
      onClose={() => onAnswer(null)}
      footer={question.choices.map((c) => (
        <Button
          key={c.value}
          autoFocus={c === focused}
          variant={c.tone === "primary" ? "primary" : "default"}
          className={c.tone === "delete" ? "btn-delete" : undefined}
          onClick={() => onAnswer(c.value)}
        >
          {c.label}
        </Button>
      ))}
    >
      <p>{question.message}</p>
    </Dialog>
  );
}

export function ExportDialog(props: {
  onCancel: () => void;
  onExport: (format: ExportFormat) => void;
}) {
  const [format, setFormat] = useState<ExportFormat>(DEFAULT_EXPORT_FORMAT);
  return (
    <Dialog
      open
      title="Export project"
      onClose={props.onCancel}
      footer={
        <>
          <Button onClick={props.onCancel}>Cancel</Button>
          <Button variant="primary" autoFocus onClick={() => props.onExport(format)}>
            Choose where to save…
          </Button>
        </>
      }
    >
      <p>
        Both hold the whole project, with its pictures and cast. <Info hint="export.format" />
      </p>
      <RadioGroup
        name="export-format"
        value={format}
        options={EXPORT_FORMATS.map((f) => ({ ...f }))}
        onChange={setFormat}
      />
    </Dialog>
  );
}
