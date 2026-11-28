// The files a project can be exported as. Both are the same zip of the project folder; ".alisketra" is our own ending
// for it, which the system opens with this app on a double-click.

import { safeFolderName } from "./naming.ts";

export const EXPORT_FORMATS = [
  {
    value: "alisketra",
    label: "Alisketra project (.alisketra)",
    description: "Double-clicking it opens Alisketra Studio.",
  },
  {
    value: "zip",
    label: "Plain zip (.zip)",
    description: "Any unzip tool can look inside.",
  },
] as const;

/** Each format's value is also its file ending. */
export type ExportFormat = (typeof EXPORT_FORMATS)[number]["value"];

export const DEFAULT_EXPORT_FORMAT: ExportFormat = "alisketra";

export const IMPORT_EXTENSIONS: readonly string[] = EXPORT_FORMATS.map((f) => f.value);

export const exportFileName = (projectName: string, format: ExportFormat): string =>
  `${safeFolderName(projectName)}.${format}`;
