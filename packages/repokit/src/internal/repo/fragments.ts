/**
 * What repokit adds to a package's config files. Each is a constant, or for
 * the public manifest a function of the Repo's compiler, checked against
 * `type-fest`'s types, so a misspelt field is a type error.
 */
import type { OmitIndexSignature, PackageJson, TsConfigJson } from "type-fest";
import type * as Settings from "./settings.ts";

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
 * What every public Library's `package.json` is merged with. Its build script
 * runs tsdown, which writes a JavaScript file for each module, then
 * `tsCompiler`, which writes their declarations beside them: the compiler
 * alone, never effect-tsgo, whose checks run in the Repo's own check. Its dev
 * script does both again on every change. `PackageJson` takes any field, so
 * only those it names are allowed here, and in `publishConfig`.
 *
 * tsdown runs the compiler itself, once it has written the JavaScript, so the
 * build is one command, which the task runner caches as one. Two commands are
 * cached apart: the compiler's declarations in `dist/` would change tsdown's
 * inputs, and tsdown, run again, would delete declarations the compiler,
 * cached, never writes back.
 *
 * @internal
 */
export const publicManifest = (tsCompiler: Settings.TsCompiler) => {
  const declarations = `${tsCompiler} -b tsconfig.build.json`;
  return {
    files: libraryFiles,
    scripts: {
      build: `tsdown --on-success ${JSON.stringify(declarations)}`,
      dev: `tsdown --watch --on-success ${JSON.stringify(declarations)}`,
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
 * tsdown, which bundles it from `src/bin.ts` into `dist/bin.mjs`, the dev
 * script runs it again on every change, and nothing in `publishConfig` swaps
 * what it runs. `files` holds the bundle, its map and `src/`, which the map
 * leads to, beside the stub each bin runs.
 *
 * @internal
 */
export const cliManifest = {
  files: ["dist/bin.mjs", "dist/bin.mjs.map", "src/**/*.ts"],
  scripts: {
    build: "tsdown",
    dev: "tsdown --watch",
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
 * emits the declarations, and their maps, that tsdown's JavaScript ships with.
 * `pkg check --fix` owns its `references`, one entry per public workspace
 * package in dependencies or peerDependencies.
 */
const buildConfig = {
  $schema: "https://json.schemastore.org/tsconfig",
  extends: "./tsconfig.json",
  include: ["src"],
  compilerOptions: {
    noEmit: false,
    composite: true,
    rootDir: "src",
    outDir: "dist",
    declaration: true,
    declarationMap: true,
    // tsdown writes the JavaScript, with its source maps.
    emitDeclarationOnly: true,
    // Leaves declarations tagged `@internal` out of the emitted `.d.ts`: exported
    // for the package's own modules, not part of its public types.
    stripInternal: true,
    // Inside dist, so deleting the build deletes its incremental cache too.
    tsBuildInfoFile: "dist/tsconfig.build.tsbuildinfo",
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
