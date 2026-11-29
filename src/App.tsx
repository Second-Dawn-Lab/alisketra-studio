import { useApp } from "./app/context.ts";
import { isLibraryRoute, isProjectRoute } from "./app/routes.ts";
import { TopBar } from "./components/TopBar.tsx";
import { Home } from "./screens/Home.tsx";
import { LibraryShell } from "./screens/library/LibraryShell.tsx";
import { ProjectShell } from "./screens/project/ProjectShell.tsx";
import { Settings } from "./screens/Settings.tsx";
import { Wizard } from "./screens/Wizard.tsx";

export function App() {
  const { route, project, library } = useApp();
  const screen = () => {
    if ((isProjectRoute(route) || isLibraryRoute(route)) && project) {
      return <ProjectShell route={route} />;
    }
    if (isLibraryRoute(route)) return library && <LibraryShell route={route} />;
    return (
      <div className="content" key={route.screen}>
        {route.screen === "wizard" ? (
          <Wizard />
        ) : route.screen === "settings" ? (
          <Settings />
        ) : (
          <Home />
        )}
      </div>
    );
  };
  return (
    <div className="app">
      <TopBar />
      {screen()}
    </div>
  );
}
