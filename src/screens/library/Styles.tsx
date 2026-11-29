// The style library: the built-in presets and the user's own styles, shared by all projects.

import { Button } from "@seconddawn/ui";
import { useLibrary } from "../../app/context.ts";
import { useQuery } from "../../app/hooks.ts";
import { Empty, PageHeader } from "../../components/common.tsx";
import { StyleBoard } from "../../components/StylePicker.tsx";
import {
  addStyle,
  listStyles,
  presetSnapshot,
  styleDescription,
  type LibraryStyle,
  type StyleSnapshot,
} from "../../data/repo/styles.ts";
import { PRESET_STYLES } from "../../data/styles/presets.ts";

/** The style as it is being worked on, in the shape the board wants. */
export const draftSnapshot = (style: LibraryStyle): StyleSnapshot => ({
  ...style,
  styleId: style.id,
  description: styleDescription(style),
});

export function Styles() {
  const { library, navigate, run } = useLibrary();
  const { data: styles } = useQuery(() => listStyles(library.db), [library]);
  if (!styles) return null;

  const create = async () => {
    const styleId = await run(() => addStyle(library.db));
    if (styleId) navigate({ screen: "style", styleId });
  };
  const newButton = (
    <Button variant="primary" onClick={() => void create()}>
      New style
    </Button>
  );

  const card = (style: StyleSnapshot, status?: string) => (
    <button
      key={style.styleId}
      type="button"
      className="style-card"
      onClick={() => navigate({ screen: "style", styleId: style.styleId })}
    >
      <StyleBoard root={library.root} style={style} />
      <span className="style-card__body">
        <span className="row row--between">
          <strong>{style.name || "Unnamed style"}</strong>
          {status && <span className="chip">{status}</span>}
        </span>
        <span className="muted">{style.description}</span>
      </span>
    </button>
  );

  return (
    <div className="page">
      <PageHeader title="Styles" hint="How pictures are drawn. Shared by all projects.">
        {newButton}
      </PageHeader>

      <h2>Your styles</h2>
      {styles.length === 0 ? (
        <Empty
          small
          line="No styles of your own yet. Make one, or open a built-in style and use it."
        />
      ) : (
        <div className="style-grid">
          {styles.map((style) =>
            card(
              draftSnapshot(style),
              style.version === 0
                ? "Not saved"
                : style.changed
                  ? `Version ${style.version} · changed`
                  : `Version ${style.version}`,
            ),
          )}
        </div>
      )}

      <h2>Built in</h2>
      <div className="style-grid">
        {PRESET_STYLES.map((preset) => card(presetSnapshot(preset)))}
      </div>
    </div>
  );
}
