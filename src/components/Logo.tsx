// The app's logo, in the version made for the current theme. Both pictures are in the page and the stylesheet shows
// one of them, so it changes in the same instant as the theme, "Auto" included.

import dark from "../assets/brand/Alisketra_Studio_Dark.png";
import light from "../assets/brand/Alisketra_Studio_Light.png";

export function Logo({ size }: { size: number }) {
  return (
    <span className="logo" style={{ width: size, height: size }}>
      <img className="logo__dark" src={dark} alt="" width={size} height={size} draggable={false} />
      <img
        className="logo__light"
        src={light}
        alt=""
        width={size}
        height={size}
        draggable={false}
      />
    </span>
  );
}
