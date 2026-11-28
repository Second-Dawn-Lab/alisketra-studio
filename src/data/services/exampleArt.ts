// Simple frame-style drawings for the example project, so it has pictures without shipping image files.

export type ExampleShot = "wide" | "closeup" | "side" | "medium" | "lamp" | "back";

const SNOW = Array.from({ length: 46 }, (_, i) => {
  const x = (i * 137) % 540;
  const y = (i * 211) % 720;
  return `<circle cx="${x}" cy="${y}" r="${1.5 + (i % 3)}" fill="#E8EEF7" opacity="0.7"/>`;
}).join("");

const pine = (x: number, y: number, s: number, fill: string) =>
  `<path transform="translate(${x} ${y}) scale(${s})" d="M0-120L40-50H18L55 15H25L70 90H-70L-25 15H-55L-18-50H-40Z" fill="${fill}"/>`;

const forest = [20, 110, 190, 290, 370, 450, 530]
  .map((x, i) => pine(x, 520 + (i % 3) * 22, 1.1 + (i % 2) * 0.35, i % 2 ? "#0F1B2E" : "#14233A"))
  .join("");

const shelter = (
  x: number,
  y: number,
  s: number,
) => `<g transform="translate(${x} ${y}) scale(${s})">
  <rect x="0" y="0" width="230" height="190" fill="#9FC3D8" opacity="0.18" stroke="#B9D2E0" stroke-width="6"/>
  <path d="M-16 0H246L232-24H-2Z" fill="#33465F"/>
  <path d="M76 0V190M153 0V190" stroke="#B9D2E0" stroke-width="4" opacity="0.7"/>
</g>`;

const lamp = (x: number) => `<g>
  <path d="M${x} 330L${x - 120} 760H${x + 120}Z" fill="#F4C766" opacity="0.14"/>
  <path d="M${x} 760V320" stroke="#46566F" stroke-width="12"/>
  <circle cx="${x}" cy="320" r="24" fill="#F6D58C"/>
</g>`;

/** A person with spiky hair, a mustard jacket and a red scarf. */
const person = (
  x: number,
  y: number,
  s: number,
  back = false,
) => `<g transform="translate(${x} ${y}) scale(${s})">
  <path d="M-34 66H34L44 190H-44Z" fill="#E8A93A"/>
  <path d="M-26 190V270M24 190V270" stroke="#1B2436" stroke-width="22" stroke-linecap="round"/>
  <circle cx="0" cy="22" r="40" fill="${back ? "#2B2620" : "#EBC3A0"}"/>
  <path d="M-40 14L-30-28L-14-8L0-36L14-10L32-26L40 16C16-6-16-6-40 14Z" fill="#2B2620"/>
  ${back ? "" : '<circle cx="-13" cy="26" r="4" fill="#2B2620"/><circle cx="14" cy="26" r="4" fill="#2B2620"/>'}
  <path d="M-34 58H34L26 82H-26Z" fill="#C2413A"/>
  <path d="M14 76L30 132L8 128Z" fill="#C2413A"/>
</g>`;

const ground =
  '<path d="M0 700Q270 668 540 706V960H0Z" fill="#C9D6E8"/><path d="M0 800L540 776V868L0 906Z" fill="#33415A"/>';

function scenery(shot: ExampleShot): string {
  switch (shot) {
    case "wide":
      return forest + ground + lamp(96) + shelter(210, 520, 1) + person(330, 574, 0.5);
    case "closeup":
      return `<g opacity="0.6">${forest}</g>${person(270, 290, 3.1)}`;
    case "side":
      return (
        forest +
        ground +
        '<path d="M0 836L540 808" stroke="#E8EEF7" stroke-width="6" stroke-dasharray="34 30"/>' +
        lamp(430)
      );
    case "medium":
      return forest + ground + shelter(60, 430, 1.75) + person(270, 460, 1.35);
    case "lamp":
      return forest + ground + lamp(270) + shelter(300, 560, 0.8);
    case "back":
      return (
        forest +
        ground +
        '<circle cx="372" cy="500" r="70" fill="#F6D58C" opacity="0.18"/><circle cx="372" cy="500" r="9" fill="#FDF0C4"/>' +
        person(190, 470, 1.5, true)
      );
  }
}

export function exampleShotSvg(shot: ExampleShot): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 540 960" width="540" height="960">
<rect width="540" height="960" fill="#1A2A47"/>
<circle cx="420" cy="140" r="46" fill="#E8EEF7" opacity="0.85"/>
${scenery(shot)}
${SNOW}
</svg>
`;
}
