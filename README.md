# Alisketra Studio

> 🚧 **Under construction.** Alisketra Studio is in early development
> (v0.1: app shell only). AI writing, image generation and narration
> are coming next. Things will change often, so expect rough edges.
>
> Follow the progress on Instagram [@alisketra](https://instagram.com/alisketra).

A desktop app for narrated, frame-style animated series and reels (still illustrated frames plus narration), for
Windows and macOS. Part of [Second Dawn](https://github.com/Second-Dawn-Lab): free, offline, private apps.

**Version 0.1 is the app shell.** Projects, writing, storyboards, cast, places and the story bible work. There is no AI,
image engine or voice engine yet, and the app never goes online.

## Run in development

Requirements: Node.js 24+ (the tests run TypeScript directly on Node's built-in SQLite), pnpm, Rust (stable).
Windows: Visual Studio Build Tools (Desktop development with C++). macOS: Xcode Command Line Tools.

Clone [`dawn-core`](https://github.com/Second-Dawn-Lab/dawn-core) **next to** this folder (`dawn-core.ref` names the
version to use):

```text
SecondDawn/
  dawn-core/
  alisketra-studio/
```

```sh
cd ../dawn-core
pnpm install
cd ../alisketra-studio
pnpm install
pnpm tauri dev
```

On Windows you can double-click [`run-Alisketra.bat`](run-Alisketra.bat) instead. It checks that pnpm and `dawn-core`
are there, that the app is not already running and that port 1420 is free, runs `pnpm install` if `node_modules` is
missing, and starts the app with a low-memory Cargo setup (`CARGO_BUILD_JOBS=2` unless you set your own). It does not
run `pnpm install` in `dawn-core`.

## Build

```sh
pnpm tauri build
```

The result is in `target/release/bundle/`: an NSIS installer on Windows, an `.app` and `.dmg` on macOS. Build each
platform on that platform. The builds are not code signed.

## Builds from GitHub

[`.github/workflows/build.yml`](.github/workflows/build.yml) runs on every push and pull request to `main`, and by
hand (Actions → Build → Run workflow). On Windows and on macOS (Apple Silicon) it checks out `dawn-core` at the
version in `dawn-core.ref`, runs the checks below and builds the app. `dawn-core` is public, so no secret is needed.

**Download the latest build:** open the repository's **Actions** tab, click the newest green **Build** run, and take a
file under **Artifacts** at the bottom of the page. GitHub only offers these downloads to signed-in users and deletes
them after the repository's retention period (90 days unless changed).

| Artifact                                | Contains                   |
| --------------------------------------- | -------------------------- |
| `alisketra-studio-windows-x64-<commit>` | The Windows installer      |
| `alisketra-studio-macos-arm64-<commit>` | The macOS disk image (dmg) |

The builds are **not signed**, so both systems warn before the first start:

- Windows: "Windows protected your PC" → **More info** → **Run anyway**.
- macOS usually calls a downloaded unsigned app "damaged". Drag it to Applications, then run
  `xattr -dr com.apple.quarantine "/Applications/Alisketra Studio.app"` in Terminal.

## Project files

A project is a **folder** while you work on it. To share or back it up, **Export project** writes one file:

| Format                                    | What it is                                                     |
| ----------------------------------------- | -------------------------------------------------------------- |
| Alisketra project (`.alisketra`), default | A zip of the project folder. Double-clicking it opens the app. |
| Plain zip (`.zip`)                        | The same zip with the usual ending, for any unzip tool.        |

**Import** takes either. It always makes a new project folder and never overwrites one.

**Double-clicking an `.alisketra` file** (after installing the app; `pnpm tauri dev` registers nothing) starts the app
or brings the running one forward. The first time, the project is imported and opened. If you already have that project
in your recent list, the app asks whether to open yours or to import the file as a second copy.

Folders and export files share the `.alisketra` ending, and one location cannot hold both under one name. That is why
Export suggests the Downloads folder.

## Checks

```sh
pnpm typecheck
pnpm lint
pnpm test
cargo test -p alisketra-studio
cargo clippy -p alisketra-studio --all-targets
```

The Rust commands need the front end built once (`pnpm build`).

## Folder structure

```text
alisketra-studio/
  src/
    data/            The data and service layer. Plain TypeScript: no React, no Tauri (ESLint enforces it).
      types.ts         The data model
      database.ts      The interfaces a platform implements: Database, AssetStore, Host
      schema.ts        Tables, schema_version and migrations
      repo/            Reading and changing episodes, script, storyboard, cast, places, bible
      services/        Create / open / export / import, actor sync, the example project
      ai/              getAiContext() and the assistant stand-in
      engines/         Seams for image and voice engines
      saveQueue.ts     Autosave
      settings.ts      App settings and the recent projects list
    platform/tauri.ts  The only front-end file that talks to Tauri
    app/             App state, routes, hooks
    screens/         One file per screen (project/ and episode/ hold the screens inside a project)
    components/      Top bar, logo, mascot, dialogs, small shared pieces
    theme/           tokens.css (all colours and fonts) and app.css
    assets/brand/    The logos, one per theme (the app icon is generated from the dark one)
  node/nodeHost.ts   Runs src/data outside the app, on node:sqlite
  tests/             Data layer tests
  src-tauri/src/     Rust: SQL bridge, asset files, project zips, settings, opening files, quitting
  src-tauri/Info.plist   macOS only: gives .alisketra files the app's icon
  .github/workflows/ The Windows and macOS builds
```

From `dawn-core` the app uses the `dawn-core` crate (data folder, atomic JSON files), `@seconddawn/ui` (buttons,
dialogs, form controls, theme switching) and `@seconddawn/settings` (the settings store). `@seconddawn/updater` is
still a placeholder there, so this version has no update check.

## Where data lives

| What                                     | Where                                                                                                                                         |
| ---------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| A project                                | A folder `<Name>.alisketra/`: `project.db` (SQLite) and `assets/`                                                                             |
| New and imported projects                | `Documents/Alisketra Studio/` (change it under Settings → advanced options)                                                                   |
| Settings, recent projects, actor library | `%AppData%\SecondDawn\alisketra-studio\` on Windows, `~/.local/share/SecondDawn/alisketra-studio/` on macOS (the shared `dawn-core` location) |

- Paths inside a project are relative (`assets/images/….png`), so a project folder can be moved or copied.
- `meta.schema_version` is stored in every database. To change the format, append a migration step in
  `src/data/schema.ts`; the app refuses projects written by a newer version.
- **Export project** zips the folder with a consistent copy of the database (see [Project files](#project-files)).
- **Actors are global.** Each project also keeps a copy of the actors its characters use, so an exported project brings
  its cast to another computer. The library wins for actors it already knows; deleting an actor sticks, unless you
  import a project that has them.
- **Autosave:** every change goes through one queue. Typing is saved after a 350 ms pause; actions are saved at once.
  Ctrl/Cmd+S, leaving a screen, losing focus, closing the window (also Alt+F4) and Quit on macOS (Cmd+Q) write
  immediately, before the app goes. Quit from the macOS Dock, logging out and shutting down do not ask the app first;
  they can lose the last fraction of a second of typing.

## Where AI, ComfyUI and MCP plug in

| Feature                       | Seam                                                                                          | To do                                                                                                                                                                                                                                             |
| ----------------------------- | --------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Writing assistant (side chat) | `Assistant` in `src/data/ai/assistant.ts`; used by `screens/project/ChatPanel.tsx`            | Implement `send()` and choose it from the "Who writes?" setting. The request already carries the context.                                                                                                                                         |
| What the AI reads             | `getAiContext(screen, sources)` in `src/data/ai/context.ts`                                   | Returns the label ("Ep 3 › Shot 5") and named text sections for each screen. Bible facts that start in a later episode are left out.                                                                                                              |
| ComfyUI / cloud images        | `imageEngineFor(choice)` in `src/data/engines/image.ts`                                       | Return a real `ImageEngine` for `comfy` / `cloud`. Pass the finished file to `uploadShotImage()`. A local server such as `127.0.0.1:8188` must be reached from Rust or added to `connect-src` in the content security policy (`tauri.conf.json`). |
| Narration (TTS)               | `VoiceEngine` in `src/data/engines/voice.ts`; Voice tab in `screens/episode/Placeholders.tsx` | Add audio files under `assets/audio/`, a migration for their paths, and the tab.                                                                                                                                                                  |
| MCP server                    | `src/data/index.ts` with `node/nodeHost.ts`                                                   | Wrap the repo functions as MCP tools. `createNodeHost(appDir)` opens the same files the app uses.                                                                                                                                                 |

Notes for the MCP server:

- It can run on Node as it is (the data layer imports use `.ts` extensions). `nodeHost.ts` does not zip projects;
  export and import live in `src-tauri/src/archive.rs`.
- The app reads again after its own changes only. If an MCP server writes while the app is open, the app needs a signal
  to refresh (for example a file watcher, or hosting the server inside the app).

## App icon

Generated from the dark logo:

```sh
pnpm tauri icon src/assets/brand/Alisketra_Studio_Dark.png
```

This also writes `android/` and `ios/` folders into `src-tauri/icons`; the app targets neither, so delete them.

## License

[MIT](LICENSE) © Second Dawn contributors. Bundled fonts: Nunito and Caveat, SIL Open Font License 1.1.
