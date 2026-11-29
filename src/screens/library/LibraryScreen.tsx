import type { LibraryRoute } from "../../app/routes.ts";
import { ActorPage } from "./ActorPage.tsx";
import { Actors } from "./Actors.tsx";
import { StylePage } from "./StylePage.tsx";
import { Styles } from "./Styles.tsx";

export function LibraryScreen({ route }: { route: LibraryRoute }) {
  switch (route.screen) {
    case "actors":
      return <Actors />;
    case "actor":
      return <ActorPage key={route.actorId} actorId={route.actorId} />;
    case "styles":
      return <Styles />;
    case "style":
      return <StylePage key={route.styleId} styleId={route.styleId} />;
  }
}
