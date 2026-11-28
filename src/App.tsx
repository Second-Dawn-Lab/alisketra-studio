import { useApp } from "./app/context.ts";
import { isProjectRoute } from "./app/routes.ts";
import { TopBar } from "./components/TopBar.tsx";
import { Home } from "./screens/Home.tsx";
import { ProjectShell } from "./screens/project/ProjectShell.tsx";
import { Settings } from "./screens/Settings.tsx";
import { Wizard } from "./screens/Wizard.tsx";

export function App() {
  const { route, project } = useApp();
  return (
    <div className="app">
      <TopBar />
      {isProjectRoute(route) && project ? (
        <ProjectShell route={route} />
      ) : (
        <div className="content" key={route.screen}>
          {route.screen === "wizard" ? (
            <Wizard />
          ) : route.screen === "settings" ? (
            <Settings />
          ) : (
            <Home />
          )}
        </div>
      )}
    </div>
  );
}
