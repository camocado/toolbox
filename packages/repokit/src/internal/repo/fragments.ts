/**
 * What repokit adds to a package's config files. Each is a constant, or for
 * the public manifest a function of the Repo's compiler, checked against
 * `type-fest`'s types, so a misspelt field is a type error.
 */
import type { OmitIndexSignature, PackageJson, TsConfigJson } from "type-fest";
import type * as Settings from "./settings.ts";
import { BUILD_CONFIG, libraryEmit } from "./build-config.ts";

/** A public Library's clean build, which runs its compiler as one task.
 * @internal
 */
export const LIBRARY_BUILD_TEMPLATE = "build-library.mjs";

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
 * The default fields for a public Library. Its build cleans and emits with
 * the Repo's compiler as one cacheable command. Watch mode emits in place so
 * the CLI's watcher can still read the previous build while it runs.
 *
 * @internal
 */
export const publicManifest = (tsCompiler: Settings.TsCompiler) => {
  return {
    files: libraryFiles,
    scripts: {
      build: `node ${LIBRARY_BUILD_TEMPLATE} ${tsCompiler}`,
      dev: `${tsCompiler} -b ${BUILD_CONFIG} --watch`,
    },
    publishConfig: {
      access: "public",
    } satisfies OmitIndexSignature<PackageJson.PublishConfig>,
    engines: {
      node: ">=26",
    },
  } satisfies OmitIndexSignature<PackageJson>;
};

/**
 * What every public CLI's `package.json` is merged with: the build script runs
 * Vite+ Pack, which bundles it from `src/bin.ts` into `dist/bin.mjs`, the dev
 * script runs it again on every change, and nothing in `publishConfig` swaps
 * what it runs. `files` holds the bundle, its map and `src/`, which the map
 * leads to, beside the stub each bin runs.
 *
 * @internal
 */
export const cliManifest = {
  files: ["dist/bin.mjs", "dist/bin.mjs.map", "src/**/*.ts"],
  scripts: {
    build: "vp pack",
    dev: "vp pack --watch --no-clean",
  },
  publishConfig: {
    access: "public",
  } satisfies OmitIndexSignature<PackageJson.PublishConfig>,
  engines: {
    node: ">=26",
  },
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
    ...libraryEmit,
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
