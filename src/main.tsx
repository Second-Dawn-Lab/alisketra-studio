// Fonts are bundled with the app (no network). Order matters: shared styles first, then the theme.
import "@fontsource-variable/nunito";
import "@fontsource-variable/caveat";
import "@seconddawn/ui/styles.css";
import "./theme/tokens.css";
import "./theme/app.css";

import { createSettingsStore } from "@seconddawn/settings";
import { applyTheme } from "@seconddawn/ui";
import React from "react";
import ReactDOM from "react-dom/client";
import { App } from "./App.tsx";
import { AppProvider } from "./app/AppProvider.tsx";
import { StudioProvider } from "./app/StudioProvider.tsx";
import { DEFAULT_SETTINGS } from "./data/settings.ts";
import { settingsBackend } from "./platform/tauri.ts";

const root = ReactDOM.createRoot(document.getElementById("root")!);

async function start() {
  const backend = settingsBackend();
  const store = createSettingsStore(DEFAULT_SETTINGS, backend);
  await store.init();
  // Before the first picture, so the window never flashes the wrong theme.
  applyTheme(store.getState().theme);
  root.render(
    <React.StrictMode>
      <AppProvider store={store} flushSettings={backend.flush}>
        <StudioProvider>
          <App />
        </StudioProvider>
      </AppProvider>
    </React.StrictMode>,
  );
}

start().catch((e) => {
  console.error(e);
  root.render(
    <main className="fatal">
      <h1>Alisketra Studio could not start</h1>
      <p>{String(e)}</p>
    </main>,
  );
});
