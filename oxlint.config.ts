import { recommended } from "@effect/tsgo/oxlint-presets";
import { recommended as camocado } from "@camocado/oxlint";
import type { OxlintConfig } from "vite-plus/lint";

/**
 * The one lint config. `vite.config.ts` imports it for `vpr check`, and editors
 * read it directly. The Effect rules need the Effect-patched Oxlint binding,
 * which `effect-tsgo` loads: the scripts run `effect-tsgo --tsrs-lint vp`, and
 * `.zed/settings.json` starts the language server as
 * `effect-tsgo --tsrs-lint oxlint --lsp`.
 */
export default {
  // Our own rules keep packages apart and name module files: see packages/oxlint-plugin.
  extends: [recommended, camocado],
  // Added to the preset's own plugins, which it keeps.
  plugins: ["import"],
  jsPlugins: [{ name: "vite-plus", specifier: "vite-plus/oxlint-plugin" }],
  rules: {
    "vite-plus/prefer-vite-plus-imports": "error",
    // Owned here rather than in tsconfig: this is what Oxlint reads.
    "effecttsgo/effect-fn-opportunity": "error",
    // Modules never import each other in a cycle, inside a package or across packages.
    "import/no-cycle": "error",
  },
  overrides: [
    {
      // A test reaches a package's public modules by its name, so the `exports` map holds
      // for it too, and its own internal modules as `#src/<path>`.
      files: ["**/test/**/*.ts", "**/*.test.ts"],
      rules: {
        "no-restricted-imports": [
          "error",
          {
            patterns: [
              {
                regex: "^\\.{1,2}/(?:[^/]+/)*src(?:/|$)",
                message:
                  "Import the package by its name and public modules, or an internal module as #src/<path>, not a relative path into src/.",
              },
            ],
          },
        ],
      },
    },
    {
      // `#src/*` is for tests: a public package publishes `imports` empty, so source using
      // it would break once installed.
      files: ["**/src/**/*.ts"],
      rules: {
        "no-restricted-imports": [
          "error",
          {
            patterns: [
              {
                regex: "^#src/",
                message: "#src/ is for tests only: import a module in src/ by its relative path.",
              },
            ],
          },
        ],
      },
    },
  ],
  // The build templates rk copies: they check as the copies this Repo runs, the root's
  // tsdown.shared.ts and each CLI's tsdown.config.ts, which `rk doctor` keeps alike.
  ignorePatterns: ["packages/repokit/templates/build/**"],
  options: { typeAware: true, typeCheck: true },
} satisfies OxlintConfig;
