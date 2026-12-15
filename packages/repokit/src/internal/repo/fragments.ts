/**
 * What repokit adds to a package's config files. Each is a constant, or for
 * the public manifest a function of the Repo's compiler, checked against
 * `type-fest`'s types, so a misspelt field is a type error.
 */
import type { OmitIndexSignature, PackageJson, TsConfigJson } from "type-fest";
import type * as Settings from "./settings.ts";

/**
 * What every public package's `package.json` is merged with, its `build`
 * script running `tsCompiler`: the compiler alone, never effect-tsgo, whose
 * checks run in the Repo's own check. `PackageJson` takes any field, so only
 * those it names are allowed here, and in `publishConfig`.
 *
 * @internal
 */
export const publicManifest = (tsCompiler: Settings.TsCompiler) =>
  ({
    files: [
      "src/**/*.ts",
      "dist/**/*.js",
      "dist/**/*.js.map",
      "dist/**/*.d.ts",
      "dist/**/*.d.ts.map",
    ],
    scripts: {
      build: `${tsCompiler} -b tsconfig.build.json`,
    },
    // `PublishConfig` takes any field too; pnpm's `imports` is the one more it uses.
    publishConfig: {
      access: "public",
      imports: {},
    } satisfies OmitIndexSignature<PackageJson.PublishConfig> & { readonly imports: object },
    engines: {
      node: ">=26",
    },
  }) satisfies OmitIndexSignature<PackageJson>;

/**
 * The `tsconfig.build.json` written into a public package that lacks one: it
 * emits a publishable package. `pkg check --fix` owns its `references`, one
 * entry per public workspace package in dependencies or peerDependencies.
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
    sourceMap: true,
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
