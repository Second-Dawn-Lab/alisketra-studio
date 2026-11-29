// The "Actors" and "Styles" entries of the left menu.

import { useApp } from "../../app/context.ts";
import type { Route } from "../../app/routes.ts";

export function LibraryNav({ route }: { route: Route }) {
  const { navigate } = useApp();
  const item = (label: string, target: Route, active: boolean) => (
    <button
      type="button"
      className="sidenav__item"
      aria-current={active ? "page" : undefined}
      onClick={() => navigate(target)}
    >
      <span>{label}</span>
    </button>
  );
  return (
    <>
      <div className="sidenav__group">STUDIO LIBRARY</div>
      {item("Actors", { screen: "actors" }, route.screen === "actors" || route.screen === "actor")}
      {item("Styles", { screen: "styles" }, route.screen === "styles" || route.screen === "style")}
    </>
  );
}
