// "Ask the studio": the side chat. UI only; it shows what an AI would receive and answers "AI not connected yet".

import { Button, Select } from "@seconddawn/ui";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useProject } from "../../app/context.ts";
import { useQuery } from "../../app/hooks.ts";
import { aiScreenOf, type LibraryRoute, type ProjectRoute } from "../../app/routes.ts";
import { Mascot } from "../../components/Mascot.tsx";
import { CHAT_MODELS, notConnectedAssistant, quickActions } from "../../data/ai/assistant.ts";
import { getAiContext } from "../../data/ai/context.ts";
import { newId } from "../../data/util.ts";
import { FieldName, Info } from "../../components/Info.tsx";

export function ChatPanel({ route }: { route: ProjectRoute | LibraryRoute }) {
  const { db, library, chat, addChat, settings, patchSettings, saver } = useProject();
  const [text, setText] = useState("");
  const [model, setModel] = useState<(typeof CHAT_MODELS)[number]["value"]>(settings.writer);
  const list = useRef<HTMLDivElement>(null);

  const screen = aiScreenOf(route);
  /** Which data the AI would receive on the current screen. */
  const { data: context } = useQuery(
    () => getAiContext(screen, { project: db, library: library.db }),
    [JSON.stringify(screen), db],
  );

  useEffect(() => {
    list.current?.scrollTo(0, list.current.scrollHeight);
  }, [chat]);

  const send = async (message: string) => {
    const trimmed = message.trim();
    if (!trimmed) return;
    setText("");
    await saver.flush().catch(() => {});
    const reply = await notConnectedAssistant.send({
      message: trimmed,
      model,
      context: await getAiContext(screen, { project: db, library: library.db }),
    });
    addChat([
      { id: newId(), from: "you", text: trimmed },
      { id: newId(), from: "studio", text: reply.text },
    ]);
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    void send(text);
  };

  return (
    <aside className="chat chrome" aria-label="Ask the studio">
      <div className="chat__head">
        <h2>Ask the studio</h2>
        <button
          type="button"
          className="icon-button"
          aria-label="Close the chat"
          onClick={() => patchSettings({ chatOpen: false })}
        >
          ×
        </button>
      </div>
      <FieldName hint="chat.model">Model</FieldName>
      <Select
        label="Model"
        value={model}
        options={CHAT_MODELS.map((m) => ({ ...m }))}
        onChange={setModel}
      />

      <div className="chat__context">
        <svg
          width="12"
          height="14"
          viewBox="0 0 12 14"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          aria-hidden
        >
          <path d="M6 13s5-4.5 5-8A5 5 0 0 0 1 5c0 3.5 5 8 5 8z" />
          <circle cx="6" cy="5" r="1.6" />
        </svg>
        <strong>{context?.label ?? "…"}</strong>
      </div>
      {context && (
        <p className="chat__reads">Would read: {context.sections.map((s) => s.name).join(", ")}</p>
      )}
      {context && settings.showAdvanced && (
        <details className="chat__sent">
          <summary>Show what would be sent</summary>
          {context.sections.map((s) => (
            <div key={s.name}>
              <strong>{s.name}</strong>
              <pre>{s.text}</pre>
            </div>
          ))}
        </details>
      )}

      <div className="chat__messages" ref={list} aria-live="polite">
        {chat.length === 0 && (
          <div className="empty empty--small">
            <Mascot size={44} />
            <p className="empty__line">Ask me about this screen.</p>
          </div>
        )}
        {chat.map((m) => (
          <div key={m.id} className={`bubble bubble--${m.from}`}>
            {m.text}
          </div>
        ))}
      </div>

      <div className="chat__quick">
        {quickActions(screen).map((action) => (
          <button key={action} type="button" className="quick" onClick={() => void send(action)}>
            {action}
          </button>
        ))}
      </div>
      <form className="chat__input" onSubmit={submit}>
        <textarea
          aria-label="Message"
          rows={2}
          value={text}
          placeholder="Ask anything about this…"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void send(text);
            }
          }}
        />
        <div className="row">
          <Info hint="chat.message" />
          <Button type="submit" disabled={!text.trim()}>
            Send
          </Button>
        </div>
      </form>
    </aside>
  );
}
