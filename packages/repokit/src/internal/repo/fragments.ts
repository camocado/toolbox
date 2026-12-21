/**
 * What repokit adds to a package's config files. Each is a constant, or for
 * a public package's manifest a function of where its Usage docs are and the
 * Repo's compiler, checked against `type-fest`'s types, so a misspelt field
 * is a type error.
 */
import type * as Path from "effect/Path";
import type { OmitIndexSignature, PackageJson, TsConfigJson } from "type-fest";
import type * as Settings from "./settings.ts";
import * as BuildConfig from "./buildConfig.ts";
import * as Clean from "./clean.ts";
import * as Workspaces from "./workspaces.ts";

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
 * Where a public package ships its Usage docs, from its folder: its build
 * copies them there, and `files` holds them.
 *
 * @internal
 */
export const USAGE_DOCS = "ai-docs";

/** The `files` entry of a public package's Usage docs. */
const usageDocsFiles = `${USAGE_DOCS}/`;

/**
 * Where the Usage docs of the package in `dir` are written, from that folder:
 * `ai-docs/<folder>/usage/`, `<folder>` being its own under `packages/`. As a
 * build script names it, with `/` on every platform.
 *
 * @internal
 */
export const usageDocsFrom = (options: {
  readonly path: Path.Path;
  readonly root: string;
  readonly dir: string;
}): string => {
  const { path, root, dir } = options;
  const folder = path.relative(path.join(root, Workspaces.MANAGED), dir);
  const written = path.join(root, Clean.AI_DOCS_FOLDER, folder, "usage");
  return BuildConfig.toPosix({ path, relative: path.relative(dir, written) });
};

/**
 * What a public package's build runs first, in its shell group: it replaces
 * the shipped Usage docs with those written at `usageDocs`, and fails when
 * there are none, so no build ships without them.
 */
const copyUsageDocs = (usageDocs: string) =>
  `rm -rf ./${USAGE_DOCS} && cp -R ${usageDocs} ./${USAGE_DOCS}`;

/**
 * The default fields for a public Library, whose Usage docs are at
 * `usageDocs`, from its folder. Its build cleans, copies the Usage docs and
 * emits with the Repo's compiler in a shell group, so Vite+ caches them as
 * one command. Watch mode emits in place so the CLI's watcher can still read
 * the previous build while it runs.
 *
 * @internal
 */
export const publicManifest = (options: {
  readonly tsCompiler: Settings.TsCompiler;
  readonly usageDocs: string;
}) =>
  ({
    files: [...libraryFiles, usageDocsFiles],
    scripts: {
      build: `(rm -rf ./dist && ${copyUsageDocs(options.usageDocs)} && ${options.tsCompiler} -b ${BuildConfig.BUILD_CONFIG})`,
      dev: `${options.tsCompiler} -b ${BuildConfig.BUILD_CONFIG} --watch`,
    },
    publishConfig: {
      access: "public",
    } satisfies OmitIndexSignature<PackageJson.PublishConfig>,
    engines: runtime.engines,
  }) satisfies OmitIndexSignature<PackageJson>;

/**
 * The `files` entries of a public CLI: the stub its bins run, the bundle, its
 * map, `src/`, which the map leads to, the notices of the third-party code the
 * bundle holds, and its Usage docs.
 *
 * @internal
 */
export const cliFiles = [
  "bin/bin.mjs",
  "dist/bin.mjs",
  "dist/bin.mjs.map",
  "src/**/*.ts",
  "THIRD_PARTY_NOTICES.md",
  usageDocsFiles,
];

/**
 * What a public CLI publishes with: nothing in `publishConfig` swaps what it
 * runs.
 *
 * @internal
 */
export const cliPublish = {
  publishConfig: {
    access: "public",
  } satisfies OmitIndexSignature<PackageJson.PublishConfig>,
  engines: runtime.engines,
} satisfies OmitIndexSignature<PackageJson>;

/**
 * What every public CLI's `package.json` is merged with, its Usage docs being
 * at `usageDocs`, from its folder: the build script copies them and runs
 * Vite+ Pack, which bundles it from `src/bin.ts` into `dist/bin.mjs`, in a
 * shell group, so Vite+ caches them as one command and never skips the
 * removal alone; the dev script runs Pack again on every change, it
 * ships `cliFiles` and publishes with `cliPublish`.
 *
 * @internal
 */
export const cliManifest = (usageDocs: string) =>
  ({
    files: cliFiles,
    scripts: {
      build: `(${copyUsageDocs(usageDocs)} && vp pack)`,
      dev: "vp pack --watch --no-clean",
    },
    ...cliPublish,
  }) satisfies OmitIndexSignature<PackageJson>;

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
