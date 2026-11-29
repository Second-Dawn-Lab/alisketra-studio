// The style of the open project: shown in the left menu, changed in a dialog. The project keeps the version it was
// given; a newer one from the library is only taken when asked for.

import { Button, Dialog } from "@seconddawn/ui";
import { useProject } from "../../app/context.ts";
import { useQuery } from "../../app/hooks.ts";
import { StyleBoard, StylePicker } from "../../components/StylePicker.tsx";
import { getProjectStyle, newerVersion, setProjectStyle } from "../../data/repo/projectStyle.ts";
import { listStyleOptions, type StyleSnapshot } from "../../data/repo/styles.ts";
import { FieldName } from "../../components/Info.tsx";

/** The project's style and what the library offers; `undefined` while loading. */
export function useProjectStyle() {
  const { db, library } = useProject();
  return useQuery(async () => {
    const style = await getProjectStyle(db);
    return {
      style,
      options: await listStyleOptions(library.db),
      newer: style && (await newerVersion(library.db, style)),
    };
  }, [db, library]).data;
}

export function ProjectStyleDialog({ onClose }: { onClose: () => void }) {
  const { workspace, library, path, navigate, run } = useProject();
  const data = useProjectStyle();
  if (!data) return null;
  const { style, options, newer } = data;
  const use = (next: StyleSnapshot) => void run(() => setProjectStyle(workspace, library, next));

  return (
    <Dialog
      open
      title="Project style"
      onClose={onClose}
      footer={
        <>
          <Button
            onClick={() => {
              onClose();
              navigate({ screen: "styles" });
            }}
          >
            Open the style library
          </Button>
          <Button variant="primary" autoFocus onClick={onClose}>
            Done
          </Button>
        </>
      }
    >
      <p className="muted">
        Places, props and shots of this project are drawn like this. Actors keep their own look.
      </p>
      <FieldName hint="project.style">Style of this project</FieldName>
      <StylePicker
        label="Project style"
        options={options}
        libraryRoot={library.root}
        current={style && { style, root: path }}
        onPick={use}
      />
      {style ? (
        <>
          <StyleBoard root={path} style={style} />
          <p>
            <strong>{style.name}</strong>
            {!style.styleId.startsWith("preset:") && ` · version ${style.version}`}
          </p>
          <p>{style.description}</p>
          {newer && (
            <p className="notice row">
              <span>
                The library has version {newer.version} of this style. This project keeps version{" "}
                {style.version}.
              </span>
              <Button onClick={() => use(newer)}>Update to latest version</Button>
            </p>
          )}
        </>
      ) : (
        <p className="notice">No style chosen yet.</p>
      )}
    </Dialog>
  );
}
