<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="src/assets/brand/Alisketra_Studio_Light.png" />
    <img src="src/assets/brand/Alisketra_Studio_Dark.png" alt="Alisketra Studio logo: a letter A wrapped in a film strip around a play button" width="112" />
  </picture>
</p>

<h1 align="center">Alisketra Studio</h1>

> 🚧 **Under construction.** Alisketra Studio is in early development
> (v0.1: app shell only). AI writing, image generation and narration
> are coming next. Things will change often, so expect rough edges.
>
> Follow the progress on Instagram [@alisketra](https://instagram.com/alisketra).

<p align="center">
  A free, open-source desktop app for <b>narrated, frame-style animated series and reels</b> (still illustrated frames plus
  narration), for Windows and macOS.<br />
  Offline, no account, no telemetry.
</p>

<p align="center">
  <a href="https://github.com/Second-Dawn-Lab/alisketra-studio/actions/workflows/build.yml"><img alt="Build" src="https://github.com/Second-Dawn-Lab/alisketra-studio/actions/workflows/build.yml/badge.svg?branch=main" /></a>
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-blue" /></a>
  <img alt="Platform: Windows and macOS" src="https://img.shields.io/badge/platform-Windows%20%7C%20macOS-0078D6" />
</p>

<h3 align="center"><a href="https://github.com/Second-Dawn-Lab/alisketra-studio/actions/workflows/build.yml?query=branch%3Amain">⬇ Download the latest build</a></h3>

## Download

There are no releases yet. Every change to `main` is built on GitHub: open the
[latest builds](https://github.com/Second-Dawn-Lab/alisketra-studio/actions/workflows/build.yml?query=branch%3Amain),
click the newest green run, and take a file under **Artifacts** at the bottom of the page. GitHub only offers these
downloads to signed-in users and deletes them after the repository's retention period (90 days unless changed).

| Artifact                                | Contains                               |
| --------------------------------------- | -------------------------------------- |
| `alisketra-studio-windows-x64-<commit>` | The Windows installer (current user)   |
| `alisketra-studio-macos-arm64-<commit>` | The disk image for Apple Silicon (dmg) |

- **Requirements:** 64-bit Windows with Microsoft's WebView2, or a Mac with Apple Silicon.
- **The builds are not code signed**, so both systems warn before the first start.
  - Windows: **"Windows protected your PC"** → **More info** → **Run anyway**.
  - macOS usually calls a downloaded unsigned app "damaged". Drag it to Applications, then run
    `xattr -dr com.apple.quarantine "/Applications/Alisketra Studio.app"` in Terminal.
- **Updates:** this version does not check for updates.

## Features

Version 0.1 is the app shell. There is no AI, image engine or voice engine yet.

- **Projects:** series, single short, reel, documentary or movie, framed for YouTube (16:9), Reels or TikTok (9:16).
- **Writing:** season story, episode cards, and for each episode a story and a script with narration lines.
- **Storyboard:** scenes and shots you drag into order; upload a picture for each shot.
- **Library:** actors you reuse across projects, characters, places with fixed facts and reference pictures, and a story
  bible.
- **Side chat:** "Ask the studio" shows what an AI would read; it is not connected yet.
- **Themes:** dark, light ("sketchbook") or following the system.
- **Autosave:** everything saves as you go. Ctrl/Cmd+S, closing the window and Quit on macOS write immediately. Quit from
  the macOS Dock, logging out and shutting down do not ask the app first; they can lose the last fraction of a second of
  typing.
- **Coming next:** AI writing, image generation and narration. The Voice and Preview tabs are placeholders.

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

## Privacy and offline use

Everything stays on your computer. This version never goes online: no account, no telemetry, no update check. Fonts are
part of the app.

| What                                     | Where                                                                                                                                         |
| ---------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| A project                                | A folder `<Name>.alisketra/`: `project.db` (SQLite) and `assets/`                                                                             |
| New and imported projects                | `Documents/Alisketra Studio/` (change it under Settings → advanced options)                                                                   |
| Settings, recent projects, actor library | `%AppData%\SecondDawn\alisketra-studio\` on Windows, `~/.local/share/SecondDawn/alisketra-studio/` on macOS (the shared `dawn-core` location) |

## Contributing

Bug reports, ideas and pull requests are welcome:
[open an issue](https://github.com/Second-Dawn-Lab/alisketra-studio/issues) and see
[CONTRIBUTING](https://github.com/Second-Dawn-Lab/.github/blob/main/CONTRIBUTING.md) and the
[Code of Conduct](CODE_OF_CONDUCT.md). To report a vulnerability, follow [SECURITY.md](SECURITY.md).

<details>
<summary><b>Build from source</b></summary>

### Prerequisites

Node.js 24+ (the tests run TypeScript directly on Node's built-in SQLite), [pnpm](https://pnpm.io), Rust (stable) and the
[Tauri prerequisites](https://tauri.app/start/prerequisites/): Visual Studio Build Tools (Desktop development with C++)
on Windows, Xcode Command Line Tools on macOS.

### Get the code

Alisketra Studio uses the shared code in [`dawn-core`](https://github.com/Second-Dawn-Lab/dawn-core), which must sit
**next to** this folder (the version in `dawn-core.ref`).

```text
SecondDawn/
  dawn-core/
  alisketra-studio/     <- this repo
```

```bash
git clone https://github.com/Second-Dawn-Lab/dawn-core
git clone https://github.com/Second-Dawn-Lab/alisketra-studio
cd dawn-core && pnpm install
cd ../alisketra-studio && pnpm install
```

### Run and check

```bash
pnpm tauri dev      # or run-Alisketra.bat on Windows
pnpm lint && pnpm typecheck && pnpm test
pnpm build          # the Rust commands need the front end built once
cargo fmt -p alisketra-studio --check
cargo clippy --workspace --all-targets && cargo test --workspace
```

[`run-Alisketra.bat`](run-Alisketra.bat) checks that pnpm and `dawn-core` are there, that the app is not already running
and that port 1420 is free, runs `pnpm install` if `node_modules` is missing, and starts the app with a low-memory Cargo
setup (`CARGO_BUILD_JOBS=2` unless you set your own). It does not run `pnpm install` in `dawn-core`.

### Build the installer

```bash
pnpm tauri build
```

The result is in `target/release/bundle/`: an NSIS installer on Windows, an `.app` and `.dmg` on macOS. Build each
platform on that platform.

[`.github/workflows/build.yml`](.github/workflows/build.yml) does this on every push and pull request to `main`, and by
hand (Actions → Build → Run workflow): on Windows and macOS it checks out `dawn-core` at the version in `dawn-core.ref`,
runs the checks above and uploads the installers. `dawn-core` is public, so no secret is needed.

### Updating dawn-core

CI checks out the `dawn-core` commit or tag named in [`dawn-core.ref`](dawn-core.ref), so builds are reproducible. To
move to a newer `dawn-core`: test locally against it, then put its commit SHA or tag in `dawn-core.ref` and commit that
together with any changes the new version needs.

### Layout

```text
src/
  data/                The data and service layer. Plain TypeScript: no React, no Tauri (ESLint enforces it).
    types.ts             The data model
    database.ts          The interfaces a platform implements: Database, AssetStore, Host
    schema.ts            Tables, schema_version and migrations
    repo/                Reading and changing episodes, script, storyboard, cast, places, bible
    services/            Create / open / export / import, actor sync, the example project
    ai/                  getAiContext() and the assistant stand-in
    engines/             Seams for image and voice engines
    saveQueue.ts         Autosave
    settings.ts          App settings and the recent projects list
  platform/tauri.ts    The only front-end file that talks to Tauri
  app/                 App state, routes, hooks
  screens/             One file per screen (project/ and episode/ hold the screens inside a project)
  components/          Top bar, logo, mascot, dialogs, small shared pieces
  theme/               tokens.css (all colours and fonts) and app.css
  assets/brand/        The logos, one per theme (the app icon is generated from the dark one)
node/nodeHost.ts       Runs src/data outside the app, on node:sqlite
tests/                 Data layer tests
src-tauri/src/         Rust: SQL bridge, asset files, project zips, settings, opening files, quitting
src-tauri/Info.plist   macOS only: gives .alisketra files the app's icon
dawn-core.ref          Pinned dawn-core version for CI
```

From `dawn-core` the app uses the `dawn-core` crate (data folder, atomic JSON files), `@seconddawn/ui` (buttons,
dialogs, form controls, theme switching) and `@seconddawn/settings` (the settings store). `@seconddawn/updater` is still
a placeholder there.

### How data is stored

- Paths inside a project are relative (`assets/images/….png`), so a project folder can be moved or copied.
- `meta.schema_version` is stored in every database. To change the format, append a migration step in
  `src/data/schema.ts`; the app refuses projects written by a newer version.
- Export zips the folder with a consistent copy of the database.
- Actors are global. Each project also keeps a copy of the actors its characters use, so an exported project brings its
  cast to another computer. The library wins for actors it already knows; deleting an actor sticks, unless you import a
  project that has them.
- Autosave: every change goes through one queue. Typing is saved after a 350 ms pause; actions are saved at once.

### Where AI, ComfyUI and MCP plug in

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

### App icon

```bash
pnpm tauri icon src/assets/brand/Alisketra_Studio_Dark.png
```

This also writes `android/` and `ios/` folders into `src-tauri/icons`; the app targets neither, so delete them.

</details>

## License

Alisketra Studio is MIT licensed. See [LICENSE](LICENSE). The bundled fonts, Nunito and Caveat, are under the SIL Open
Font License 1.1.

## Part of Second Dawn

Alisketra Studio is a [Second Dawn](https://github.com/Second-Dawn-Lab) app. Second Dawn builds free, open-source desktop
apps that run on your own computer. Also from Second Dawn: [Owl-L](https://github.com/Second-Dawn-Lab/owll), an offline
translator, and [Snipmunk](https://github.com/Second-Dawn-Lab/snipmunk), a screenshot clipboard.
