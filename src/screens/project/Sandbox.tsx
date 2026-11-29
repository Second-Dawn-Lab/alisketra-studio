// The sandbox: trying things out before they become actors, places or props. It comes with places and props.

import { Empty, PageHeader } from "../../components/common.tsx";

export function Sandbox() {
  return (
    <div className="page">
      <PageHeader title="Sandbox" hint="Try things out, and keep what works." />
      <Empty line="The sandbox arrives in the next part of v0.2, together with places and props." />
    </div>
  );
}
