import * as fs from "node:fs";
import {
  antipattern,
  correctness,
  effectNative,
  recommended,
  style,
} from "@effect/tsgo/oxlint-presets";
import { Presets, RestrictedProperties, recommended as camocado } from "@camocado/oxlint";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import * as Jsonc from "effect/encoding/Jsonc";
import type { OxlintConfig } from "vite-plus/lint";

/**
 * Properties no Effect code uses, tests included: one way to prompt (ADR-0001), which holds for
 * Flag, Argument and Param, and the methods that return -1.
 */
const RESTRICTED_IN_EFFECT_CODE = [
  RestrictedProperties.fallbackPrompt,
  ...RestrictedProperties.minusOneMethods,
];

/** The part of tsconfig.base.json read here. Without the list, linting fails. */
const TsconfigBase = Schema.Struct({
  compilerOptions: Schema.Struct({
    plugins: Schema.Tuple([
      Schema.Struct({ namespaceImportPackages: Schema.NonEmptyArray(Schema.String) }),
    ]),
  }),
});

const tsconfigBase = Jsonc.parse(
  fs.readFileSync(new URL("./tsconfig.base.json", import.meta.url), "utf8"),
).pipe(Result.getOrThrow, Schema.decodeUnknownSync(TsconfigBase));

/**
 * A barrel of a package `namespaceImportPackages` lists, such as `effect`, `effect/cli` or
 * `@camocado/clikit/repo`: every part of its path after the package's name is lowercase, where a
 * module's last part is in PascalCase. A part with a dot is a file, such as `package.json`.
 */
const BARREL = `^(${tsconfigBase.compilerOptions.plugins[0].namespaceImportPackages.join("|")})(/[a-z][^/.]*)*$`;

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
  // errors. See packages/oxlint.
  extends: [antipattern, correctness, effectNative, style, recommended, camocado],
  // Added to the preset's own plugins, which it keeps.
  plugins: ["import", "typescript"],
  jsPlugins: [{ name: "vite-plus", specifier: "vite-plus/oxlint-plugin" }],
  // The Package skills `skills sync` links in: each is linted in its package. Git ignores the
  // links in `.agents/skills/`, but not what is behind `.claude/skills`, itself a link there.
  ignorePatterns: [".agents/skills/**", ".claude/skills/**"],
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
    // And from its own path: a barrel loads every module it exports in code Node runs unbundled.
    // The rule above reports only a module taken by name; this one, any import from a barrel.
    "no-restricted-imports": [
      "error",
      {
        patterns: [
          {
            regex: BARREL,
            message:
              'This is a barrel, which loads every module it exports. Import the module by its own path, such as `import * as Schema from "effect/Schema"`. `pipe` is `Function.pipe` from "effect/Function", or a value\'s own `.pipe(…)`.',
          },
        ],
      },
    ],
    // JSON.parse is banned in source, where what it reads can be wrong.
    "no-restricted-properties": [
      "error",
      ...RESTRICTED_IN_EFFECT_CODE,
      RestrictedProperties.jsonParse,
    ],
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
        "no-restricted-properties": ["error", ...RESTRICTED_IN_EFFECT_CODE],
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
      // This file runs as lint starts, outside any Effect, and what it can't read should throw.
      files: ["oxlint.config.ts"],
      rules: { "effecttsgo/node-builtin-import": "off", "effecttsgo/schema-sync": "off" },
    },
    {
      // `rk pkg add` generates a new package's dependencies, so the manifest beside a
      // Starter lists none: its imports resolve to repokit's own.
      files: ["packages/repokit/templates/starters/**/*.ts"],
      rules: { "camocado/no-extraneous-dependencies": "off" },
    },
    {
      // The lint plugin exports rules, not the modules they are in, and a rule is what its
      // tester runs: its tests reach them in src/.
      files: ["packages/oxlint/test/**/*.ts"],
      rules: { "camocado/no-internal-imports": "off" },
    },
    {
      // The lint package's files aren't named as Effect's are, by choice: ai-docs/MODULES.md.
      files: ["packages/oxlint/src/**/*.{ts,tsx}", "packages/oxlint/test/**/*.ts"],
      plugins: ["unicorn"],
      rules: {
        "unicorn/filename-case": ["error", { case: "kebabCase", ignore: ["^index\\.tsx?$"] }],
      },
    },
    {
      // No Effect in these: a CLI's stub runs before its bundle, and so Effect, loads, and the
      // lint plugin doesn't depend on it. Last, so it also holds for the plugin's tests.
      files: ["**/*.mjs", "packages/oxlint/**/*.ts"],
      rules: {
        ...Presets.allOff([antipattern, correctness, effectNative, style]),
        "no-restricted-properties": "off",
      },
    },
  ],
  // Effect's presets only warn, so a warning fails the check too: a rule that is on holds.
  options: { typeAware: true, typeCheck: true, denyWarnings: true },
} satisfies OxlintConfig;
