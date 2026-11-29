// The studio library outside a project: actors and styles, with the way back to the projects.

import { useEffect, useRef } from "react";
import { useApp } from "../../app/context.ts";
import type { LibraryRoute } from "../../app/routes.ts";
import { Mascot } from "../../components/Mascot.tsx";
import { LibraryScreen } from "./LibraryScreen.tsx";
import { LibraryNav } from "./LibraryNav.tsx";

export function LibraryShell({ route }: { route: LibraryRoute }) {
  const { navigate } = useApp();
  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => {
    scroller.current?.scrollTo(0, 0);
  }, [route]);

  return (
    <div className="shell">
      <nav className="sidenav chrome" aria-label="Studio library">
        <div className="sidenav__title">Studio library</div>
        <div className="sidenav__sub">Shared by all projects</div>
        <button
          type="button"
          className="sidenav__item"
          onClick={() => navigate({ screen: "home" })}
        >
          ← Projects
        </button>
        <LibraryNav route={route} />
        <div className="sidenav__foot">
          <Mascot size={26} />
          <span>Everything saves as you go.</span>
        </div>
      </nav>
      <div className="content" ref={scroller}>
        <LibraryScreen route={route} />
      </div>
    </div>
  );
}
