import type { Place } from "../../data/types.ts";

/** The place chip of a scene. */
export function PlaceSelect(props: {
  places: Place[];
  value: string | null;
  onChange: (id: string | null) => void;
}) {
  return (
    <select
      className="place-chip"
      aria-label="Place"
      value={props.value ?? ""}
      onChange={(e) => props.onChange(e.target.value || null)}
    >
      <option value="">No place</option>
      {props.places.map((p) => (
        <option key={p.id} value={p.id}>
          {p.name}
        </option>
      ))}
    </select>
  );
}
