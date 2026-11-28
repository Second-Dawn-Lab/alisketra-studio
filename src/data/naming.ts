// Names that are safe as folder names on Windows and macOS.

export const PROJECT_SUFFIX = ".alisketra";

const RESERVED = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\.|$)/i;
// Characters Windows forbids in names ("/" and ":" matter on macOS too), and control characters.
// eslint-disable-next-line no-control-regex
const FORBIDDEN = /[<>:"/\\|?*\u0000-\u001f\u007f]/g;

/** A project name turned into the stem of its folder name. Never empty. */
export function safeFolderName(name: string): string {
  let stem = name.replace(FORBIDDEN, " ").replace(/\s+/g, " ").trim();
  // Short enough for file systems that count bytes, without cutting a character in half.
  stem = Array.from(stem).slice(0, 60).join("");
  // Windows drops trailing dots and spaces; leading dots would hide the folder on macOS.
  stem = stem.replace(/^[. ]+/, "").replace(/[. ]+$/, "");
  if (!stem) return "Untitled";
  return RESERVED.test(stem) ? `_${stem}` : stem;
}
