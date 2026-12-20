import {
  antipattern,
  correctness,
  effectNative,
  recommended,
  style,
} from "@effect/tsgo/oxlint-presets";
import { recommended as camocado } from "@camocado/oxlint";
import type { OxlintConfig } from "vite-plus/lint";

/** Properties no Effect code uses, tests included. By property alone unless it says otherwise. */
const BANNED = [
  // One way to prompt (ADR-0001), so it holds for Flag, Argument and Param.
  {
    property: "withFallbackPrompt",
    message: "Ask from the handler, through Ask in @camocado/clikit (ADR-0001).",
  },
  // These return -1 for nothing found, which no type makes the caller handle.
  ...[
    { property: "findIndex", use: "Array.findFirstIndex" },
    { property: "findLastIndex", use: "Array.findLastIndex" },
    { property: "indexOf", use: "String.indexOf or Array.findFirstIndex" },
    { property: "lastIndexOf", use: "String.lastIndexOf or Array.findLastIndex" },
    { property: "search", use: "String.search" },
  ].map(({ property, use }) => ({
    property,
    allowObjects: ["Array", "String"],
    message: `It returns -1 for nothing found. Use Effect's ${use}, which returns an Option.`,
  })),
];

/** Banned in source, where what it reads can be wrong. */
const JSON_PARSE = {
  object: "JSON",
  property: "parse",
  message:
    "It throws, and returns any. Decode with Schema.fromJsonString, which fails as an Effect.",
};

/** A test's relative import into `src/`, which reaches past the `exports` map. */
const RELATIVE_SRC = {
  regex: "^\\.{1,2}/(?:[^/]+/)*src(?:/|$)",
  message:
    "Import the package by its name and public modules, or an internal module as #src/<path>, not a relative path into src/.",
};

/** A test's import of an internal module, which only the files in `SRC_IMPORTERS` may make. */
const SRC_IMPORT = {
  regex: "^#src/",
  message:
    "Test a library through its public modules and a CLI through its commands (ai-docs/TESTING.md). To test an internal module below them, add this file to SRC_IMPORTERS in oxlint.config.ts, with why.",
};

/**
 * The test files that import internal modules as `#src/<path>`, each with why it tests below
 * the seam a person or a caller uses (ai-docs/TESTING.md).
 */
const SRC_IMPORTERS: Readonly<Record<string, string>> = {
  "**/test/cli.test.ts":
    "The cli Starter's test, and each CLI's copy of it: a CLI exports no modules, so the command it runs is in src/.",
  "packages/repokit/test/commands.test.ts":
    "repokit is a CLI and exports no modules: rk's commands, and the errors and settings its tests check them by, are in src/.",
  "packages/repokit/test/utils/testRepo.ts":
    "It builds the real Repo service and its Starters, which are repokit's own, for the command tests to run over.",
  "packages/repokit/test/utils/testSettings.ts":
    "It gives a test's Repo its settings, of repokit's own Settings type.",
  "packages/repokit/test/Toolchain.test.ts":
    "The one run on the real toolchain, pnpm and vp, under the Repo service: too slow to repeat through each command.",
  "packages/repokit/test/repo.test.ts":
    "The Repo service on a real disk, where the command tests hold the Repo in memory.",
  "packages/repokit/test/plan.test.ts":
    "The planners' tables of Repos, layouts, Windows paths, generated text and steps of one run, which rk can't show cheaply.",
  "packages/repokit/test/model.test.ts":
    "The package name and scope decoders over a table of inputs.",
  "packages/repokit/test/docExamples.test.ts":
    "Finding doc examples and mapping compiler errors back to them, over a table of source texts.",
  "packages/repokit/test/errors.test.ts":
    "Type-level: every RepoError class gives a userMessage, which no run of rk can show.",
  "packages/repokit/test/settingsSchema.test.ts":
    "The JSON Schema repokit ships matches the Effect Schema it comes from, which no run of rk shows.",
};

/** Every Effect rule, off, for files that don't use Effect. */
const EFFECT_OFF = Object.fromEntries(
  [antipattern, correctness, effectNative, style]
    .flatMap(({ rules }) => Object.keys(rules ?? {}))
    .map((rule) => [rule, "off" as const]),
);

/**
 * The one lint config. `vite.config.ts` imports it for `vpr check`, and editors
 * read it directly. The Effect rules need the Effect-patched Oxlint binding,
 * which `effect-tsgo` loads: the scripts run `effect-tsgo --tsrs-lint vp`, and
 * `.zed/settings.json` starts the language server as
 * `effect-tsgo --tsrs-lint oxlint --lsp`.
 */
export default {
  // Effect's presets but `maintainers`, whose one rule is about API stability, as those off below
  // are. `recommended` adds no rule to them: last of Effect's, so the rules it calls serious,
  // such as an Effect never run, are errors in an editor rather than warnings. Our own rules
  // cover what none of Effect's does: they keep packages apart and name modules, keys and
  // errors. See packages/oxlint-plugin.
  extends: [antipattern, correctness, effectNative, style, recommended, camocado],
  // Added to the preset's own plugins, which it keeps.
  plugins: ["import", "typescript"],
  jsPlugins: [{ name: "vite-plus", specifier: "vite-plus/oxlint-plugin" }],
  rules: {
    "vite-plus/prefer-vite-plus-imports": "error",
    // Owned here rather than in tsconfig: this is what Oxlint reads.
    "effecttsgo/effect-fn-opportunity": "error",
    // Off, as Effect's own repo has them in its tsconfig.base.json. An error's
    // identity is its module's type ID (ai-docs/EFFECT-PATTERNS.md), not a brand.
    // Every package uses Effect's unstable and experimental modules, at the one
    // version the catalog pins, so the tests meet any break first.
    "effecttsgo/schema-class-missing-brand": "off",
    "effecttsgo/unstable-api-usage": "off",
    "effecttsgo/experimental-api-usage": "off",
    // Modules never import each other in a cycle, inside a package or across packages.
    "import/no-cycle": "error",
    // An import used only for its types says so: `verbatimModuleSyntax` keeps any other
    // in what a build emits, which loads the module for nothing.
    "typescript/consistent-type-imports": ["error", { fixStyle: "inline-type-imports" }],
    // Effect code uses Effect's FileSystem, Path and ChildProcess, so the program picks the
    // platform (ADR-0005). Node modules Effect has no counterpart for, such as node:url, pass.
    "effecttsgo/node-builtin-import": "error",
    // Off: they report every native method that has an Effect counterpart, such as `map`, `join`
    // and `Object.entries`, which Effect's own source uses far more than the counterparts. The
    // bans below cover the methods that return -1; the `typescript-effect` skill says when else
    // to use Effect's.
    "effecttsgo/prefer-effect-array": "off",
    "effecttsgo/prefer-effect-record": "off",
    "effecttsgo/prefer-effect-string": "off",
    // Off: a hand-written clamp or sum on plain numbers is as clear as Effect's.
    "effecttsgo/prefer-effect-number": "off",
    // Off: they can't tell `JSON.parse`, banned below, from `JSON.stringify` on our own data.
    "effecttsgo/global-json": "off",
    "effecttsgo/global-json-in-effect": "off",
    // Off: our own `camocado/effect-ids` holds keys to another form. This one puts an internal
    // module's path in its key, which then changes when the file moves.
    "effecttsgo/deterministic-keys": "off",
    // Another package's module is imported as a namespace. tsconfig.base.json lists the packages.
    "effecttsgo/prefer-namespace-import": "error",
    "no-restricted-properties": ["error", ...BANNED, JSON_PARSE],
    // Off: the plugin turns these on by default, and each reports code already here.
    "typescript/no-base-to-string": "off",
    "typescript/no-misused-spread": "off",
    "typescript/prefer-as-const": "off",
    "typescript/require-array-sort-compare": "off",
    "typescript/unbound-method": "off",
  },
  overrides: [
    {
      files: ["**/test/**/*.ts"],
      plugins: ["unicorn"],
      rules: {
        // A `JSON.parse` that throws fails the test, as it should.
        "no-restricted-properties": ["error", ...BANNED],
        // `expect(yield* …)` reads well as it is.
        "effecttsgo/yield-in-call-argument": "off",
        // Whether a test's own steps run in parallel decides nothing.
        "effecttsgo/missing-concurrency-option": "off",
        // How a test's helper can be called doesn't matter.
        "effecttsgo/missing-pipeable-signature": "off",
        // Each test is its own entry point, so a layer it gives an Effect, its own or the CLI's
        // it starts, is given at one. Effect's own tests provide layers per test too.
        "effecttsgo/strict-effect-provide": "off",
        // On with `unicorn`, which `recommended` adds here to name test files. A spread
        // groups a command line's arguments, a group a line, where the formatter would
        // otherwise put each on its own.
        "unicorn/no-useless-spread": "off",
      },
    },
    {
      // Pack's options run only while a CLI is built, outside any Effect.
      files: ["packages/clikit/src/pack/**/*.ts"],
      rules: { "effecttsgo/node-builtin-import": "off" },
    },
    {
      // `rk pkg add` generates a new package's dependencies, so the manifest beside a
      // Starter lists none: its imports resolve to repokit's own.
      files: ["packages/repokit/templates/starters/**/*.ts"],
      rules: { "camocado/no-extraneous-dependencies": "off" },
    },
    {
      // A test reaches a package's public modules by its name, so the `exports` map holds
      // for it too, and an internal module only by exception, as `#src/<path>`.
      files: ["**/test/**/*.ts", "**/*.test.ts"],
      rules: { "no-restricted-imports": ["error", { patterns: [RELATIVE_SRC, SRC_IMPORT] }] },
    },
    {
      // The files allowed #src/: the lint plugin's tests, as it exports rules, not their
      // modules, and a rule is what its tester runs; and SRC_IMPORTERS, each with its reason.
      files: ["packages/oxlint-plugin/test/**/*.ts", ...Object.keys(SRC_IMPORTERS)],
      rules: { "no-restricted-imports": ["error", { patterns: [RELATIVE_SRC] }] },
    },
    {
      // `#src/*` is for tests: it leads to `src/`'s TypeScript, which the build in `dist/`
      // never imports and Node won't run from `node_modules`.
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
    {
      // A lint rule's file is named for the rule's ID, which is kebab-case, and so is its test.
      files: [
        "packages/oxlint-plugin/src/internal/rules/**/*.{ts,tsx}",
        "packages/oxlint-plugin/test/*.test.ts",
      ],
      plugins: ["unicorn"],
      rules: {
        "unicorn/filename-case": ["error", { case: "kebabCase", ignore: ["^index\\.tsx?$"] }],
      },
    },
    {
      // No Effect in these: a CLI's stub runs before its bundle, and so Effect, loads, and the
      // lint plugin doesn't depend on it. Last, so it also holds for the plugin's tests.
      files: ["**/*.mjs", "packages/oxlint-plugin/**/*.ts"],
      rules: { ...EFFECT_OFF, "no-restricted-properties": "off" },
    },
  ],
  // Effect's presets only warn, so a warning fails the check too: a rule that is on holds.
  options: { typeAware: true, typeCheck: true, denyWarnings: true },
} satisfies OxlintConfig;
