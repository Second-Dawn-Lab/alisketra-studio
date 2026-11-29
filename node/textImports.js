// Lets Node import a text file as the app's bundler does: `import words from "./words.txt?raw"`. The data layer runs
// outside the app in the tests: node --import ./node/textImports.js

import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { URL } from "node:url";

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (!specifier.endsWith("?raw")) return nextResolve(specifier, context);
    return { url: new URL(specifier, context.parentURL).href, shortCircuit: true };
  },
  load(url, context, nextLoad) {
    if (!url.endsWith("?raw")) return nextLoad(url, context);
    const text = readFileSync(new URL(url.slice(0, -"?raw".length)), "utf8");
    return {
      format: "module",
      source: `export default ${JSON.stringify(text)};`,
      shortCircuit: true,
    };
  },
});
