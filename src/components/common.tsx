// Small pieces used across screens.

import {
  useLayoutEffect,
  useRef,
  useState,
  type InputHTMLAttributes,
  type ReactNode,
  type TextareaHTMLAttributes,
} from "react";
import { useDraft } from "../app/hooks.ts";
import { assetUrl } from "../platform/tauri.ts";
import { Mascot } from "./Mascot.tsx";

/** Every empty screen: one line that explains it, and one action. */
export function Empty(props: { line: string; action?: ReactNode; small?: boolean }) {
  return (
    <div className={props.small ? "empty empty--small" : "empty"}>
      <Mascot size={props.small ? 48 : 76} />
      <p className="empty__line">{props.line}</p>
      {props.action}
    </div>
  );
}

interface DraftProps {
  /** Identifies the field for autosave, e.g. "story:<id>". */
  saveKey: string;
  value: string;
  save: (value: string) => Promise<unknown>;
}

export function DraftInput({
  saveKey,
  value,
  save,
  ...rest
}: DraftProps & Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange">) {
  const [draft, change] = useDraft(saveKey, value, save);
  return <input type="text" {...rest} value={draft} onChange={(e) => change(e.target.value)} />;
}

/** A text area that autosaves. With `grow`, it is as tall as its text. */
export function DraftArea({
  saveKey,
  value,
  save,
  grow,
  ...rest
}: DraftProps & { grow?: boolean } & Omit<
    TextareaHTMLAttributes<HTMLTextAreaElement>,
    "value" | "onChange"
  >) {
  const [draft, change] = useDraft(saveKey, value, save);
  const ref = useRef<HTMLTextAreaElement>(null);

  useLayoutEffect(() => {
    const area = ref.current;
    if (!grow || !area) return;
    const fit = () => {
      area.style.height = "0px";
      area.style.height = `${area.scrollHeight + 2}px`;
    };
    fit();
    // Lines wrap differently when the width changes.
    let width = area.clientWidth;
    const observer = new ResizeObserver(() => {
      if (area.clientWidth !== width) {
        width = area.clientWidth;
        fit();
      }
    });
    observer.observe(area);
    return () => observer.disconnect();
  }, [grow, draft]);

  return <textarea {...rest} ref={ref} value={draft} onChange={(e) => change(e.target.value)} />;
}

/** A picture from a project or the actor library. Says so when the file is missing or damaged. */
export function Picture(props: { root: string; path: string; alt: string }) {
  const [broken, setBroken] = useState<string | null>(null);
  if (broken === props.path) return <span className="missing">Picture cannot be shown</span>;
  return (
    <img
      src={assetUrl(props.root, props.path)}
      alt={props.alt}
      draggable={false}
      loading="lazy"
      onError={() => setBroken(props.path)}
    />
  );
}

/** Where a picture came from: "ComfyUI · Qwen-Image-Edit · 38 s", "Uploaded". */
export function SourceBadge({ text }: { text: string }) {
  return (
    <span className="source-badge" title={text}>
      {text}
    </span>
  );
}

/** A row of mutually exclusive buttons. */
export function Pills<T extends string | number>(props: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  return (
    <div className="pills" role="radiogroup" aria-label={props.label}>
      {props.options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={o.value === props.value}
          className="pill"
          onClick={() => props.onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function PageHeader(props: { title: string; hint?: string; children?: ReactNode }) {
  return (
    <header className="page-header">
      <div>
        <h1>{props.title}</h1>
        {props.hint && <p className="muted">{props.hint}</p>}
      </div>
      <div className="page-header__actions">{props.children}</div>
    </header>
  );
}
