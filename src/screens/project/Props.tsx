// Props: the objects of the story. Their pictures come with the next part of v0.2.

import { Empty, PageHeader } from "../../components/common.tsx";

export function Props() {
  return (
    <div className="page">
      <PageHeader title="Props" hint="Objects that have to look the same in every shot." />
      <Empty line="Props arrive in the next part of v0.2, together with places." />
    </div>
  );
}
