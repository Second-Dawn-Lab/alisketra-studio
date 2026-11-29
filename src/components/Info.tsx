// The small "i" next to an input field: one sentence on what it is for, and an example.

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { HINTS, type HintKey } from "../data/hints.ts";

export function Info({ hint }: { hint: HintKey }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLSpanElement>(null);
  const bubble = useRef<HTMLSpanElement>(null);
  const { about, example } = HINTS[hint];

  useEffect(() => {
    if (!open) return;
    const outside = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    // Escape closes the hint only, not a dialog around it.
    const escape = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      setOpen(false);
    };
    document.addEventListener("mousedown", outside);
    window.addEventListener("keydown", escape, true);
    return () => {
      document.removeEventListener("mousedown", outside);
      window.removeEventListener("keydown", escape, true);
    };
  }, [open]);

  // Beside the button, moved back inside the window where it would stick out.
  useLayoutEffect(() => {
    const element = bubble.current;
    if (!open || !element) return;
    element.style.transform = "";
    const { left, right } = element.getBoundingClientRect();
    const over = right - (window.innerWidth - 8);
    const shift = over > 0 ? -over : left < 8 ? 8 - left : 0;
    element.style.transform = `translateX(${shift}px)`;
  }, [open]);

  return (
    <span className="info" ref={box}>
      <button
        type="button"
        className="info__button"
        aria-label={`What is this? ${about}`}
        aria-expanded={open}
        onClick={(e) => {
          // Inside a label the click must not reach the field.
          e.preventDefault();
          setOpen(!open);
        }}
      >
        i
      </button>
      {open && (
        <span className="info__bubble" role="tooltip" ref={bubble}>
          <span>{about}</span>
          <span className="info__example">Example: {example}</span>
        </span>
      )}
    </span>
  );
}

/** A field's name with its "i". The input needs its own `aria-label`. */
export function FieldName({ children, hint }: { children: React.ReactNode; hint: HintKey }) {
  return (
    <span className="field__label">
      {children}
      <Info hint={hint} />
    </span>
  );
}
