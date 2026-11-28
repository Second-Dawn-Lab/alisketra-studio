import js from "@eslint/js";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["**/node_modules/", "**/dist/", "**/target/", "**/target-*/", "src-tauri/gen/"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  // The data layer must stay free of UI and desktop code, so that other front ends (an MCP server) can use it.
  {
    files: ["src/data/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: [
                "react",
                "react-dom",
                "@tauri-apps/*",
                "@seconddawn/*",
                "**/app/*",
                "**/screens/*",
                "**/platform/*",
              ],
              message:
                "src/data is plain TypeScript: no React, Tauri or app code. Add to the Host interface instead.",
            },
          ],
        },
      ],
    },
  },
);
