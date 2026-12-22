/**
 * What repokit adds to a package's config files. Each is a constant, or for
 * the public manifest a function of the Repo's compiler, checked against
 * `type-fest`'s types, so a misspelt field is a type error.
 */
import type { OmitIndexSignature, PackageJson, TsConfigJson } from "type-fest";
import type * as Settings from "../Settings.ts";
import * as BuildConfig from "../BuildConfig.ts";

/**
 * What is particular to the runtime a package here runs on: Node, the only one.
 *
 * @internal
 */
export const runtime = {
  /** Effect's package for the platform. */
  platform: "@effect/platform-node",
  /** The package of its ambient types, and the name a `tsconfig.json` lists them by. */
  types: { package: "@types/node", ambient: "node" },
  /** The `engines` of a package that is published. */
  engines: { node: ">=26" },
} as const;

/**
 * The `files` entries of a public Library: its source, and the build beside it.
 *
 * @internal
 */
export const libraryFiles = [
  "src/**/*.ts",
  "dist/**/*.js",
  "dist/**/*.js.map",
  "dist/**/*.d.ts",
  "dist/**/*.d.ts.map",
];

/**
 * Where a public package keeps its Usage docs, from its folder, as `files`
 * lists them: they ship as they are written.
 *
 * @internal
 */
export const USAGE_DOCS = "ai-docs/";

/**
 * The default fields for a public Library. Its build cleans and emits with
 * the Repo's compiler in a shell group so Vite+ caches them as one command.
 * Watch mode emits in place so the CLI's watcher can still read the previous
 * build while it runs.
 *
 * @internal
 */
export const publicManifest = (tsCompiler: Settings.TsCompiler) =>
  ({
    files: [...libraryFiles, USAGE_DOCS],
    scripts: {
      build: `(rm -rf ./dist && ${tsCompiler} -b ${BuildConfig.BUILD_CONFIG})`,
      dev: `${tsCompiler} -b ${BuildConfig.BUILD_CONFIG} --watch`,
    },
    publishConfig: {
      access: "public",
    } satisfies OmitIndexSignature<PackageJson.PublishConfig>,
    engines: runtime.engines,
  }) satisfies OmitIndexSignature<PackageJson>;

/**
 * What every public CLI's `package.json` is merged with: the build script runs
 * Vite+ Pack, which bundles it from `src/bin.ts` into `dist/bin.mjs`, the dev
 * script runs it again on every change, and nothing in `publishConfig` swaps
 * what it runs. `files` holds the stub its bins run, the bundle, its map, `src/`, which the map leads
 * to, the notices of the third-party code the bundle holds, and its Usage docs.
 *
 * @internal
 */
export const cliManifest = {
  files: [
    "bin/bin.mjs",
    "dist/bin.mjs",
    "dist/bin.mjs.map",
    "src/**/*.ts",
    "THIRD_PARTY_NOTICES.md",
    USAGE_DOCS,
  ],
  scripts: {
    build: "vp pack",
    dev: "vp pack --watch --no-clean",
  },
  publishConfig: {
    access: "public",
  } satisfies OmitIndexSignature<PackageJson.PublishConfig>,
  engines: runtime.engines,
} satisfies OmitIndexSignature<PackageJson>;

/**
 * The `tsconfig.build.json` written into a public Library that lacks one: it
 * emits JavaScript, declarations, and maps from the same source modules.
 * `pkg check --fix` owns its `references`, one entry per public workspace
 * package in dependencies or peerDependencies.
 */
const buildConfig = {
  $schema: "https://json.schemastore.org/tsconfig",
  extends: "./tsconfig.json",
  include: ["src"],
  compilerOptions: {
    composite: true,
    ...BuildConfig.libraryEmit,
  },
  references: [],
} satisfies TsConfigJson & { readonly $schema: string };

/**
 * The text of the `tsconfig.build.json` written into a public package that
 * lacks one.
 *
 * @internal
 */
export const buildConfigText = `${JSON.stringify(buildConfig, null, 2)}\n`;

/**
 * What `rk jsdoc check` adds to a package's own `compilerOptions` to typecheck
 * the examples in its JSDoc comments. Every other option is the package's own.
 *
 * @internal
 */
export const examplesCompilerOptions = {
  // An example ends in a value it shows, not one it uses: `const layer = …`.
  noUnusedLocals: false,
  noUnusedParameters: false,
} satisfies TsConfigJson["compilerOptions"];
