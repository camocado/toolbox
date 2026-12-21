/**
 * Which pnpm a Repo made for a test is on, for testing code that runs the real
 * pnpm, or Vite+ over it, in one.
 *
 * @since 1.0.0
 */
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import type * as PlatformError from "effect/PlatformError";
import * as Schema from "effect/Schema";

const Manifest = Schema.fromJsonString(
  Schema.Struct({
    devEngines: Schema.Struct({
      packageManager: Schema.Struct({ name: Schema.Literal("pnpm"), version: Schema.String }),
    }),
  }),
);

/**
 * The `devEngines` of a `package.json` that keeps its Repo on one pnpm.
 *
 * @category models
 * @since 1.0.0
 */
export interface DevEngines {
  readonly packageManager: {
    readonly name: "pnpm";
    readonly version: string;
    readonly onFail: "ignore";
  };
}

/**
 * The `devEngines` for a test Repo's root `package.json`: the pnpm the Repo at
 * `root` is on, which is installed already, so nothing looks one up online.
 *
 * **When to use**
 *
 * Use in every Repo a test makes and runs the real `vp` or pnpm in. Without a
 * version, `vp` looks up the latest pnpm on the registry; unless `onFail` is
 * `"ignore"`, pnpm looks up the version it is given. Either can outlast a test's
 * timeout.
 *
 * **Details**
 *
 * Fails when the `package.json` at `root` doesn't name pnpm and its version in
 * `devEngines.packageManager`.
 *
 * **Example** (A test Repo's root `package.json`)
 *
 * ```ts
 * import * as TestPnpm from "@camocado/clikit/testing/TestPnpm"
 * import * as Effect from "effect/Effect"
 *
 * const manifest = Effect.map(TestPnpm.devEngines("/path/to/my-repo"), (devEngines) =>
 *   JSON.stringify({ name: "test-repo", private: true, devEngines })
 * )
 * ```
 *
 * @category constructors
 * @since 1.0.0
 */
export const devEngines: (
  root: string,
) => Effect.Effect<
  DevEngines,
  PlatformError.PlatformError | Schema.SchemaError,
  FileSystem.FileSystem | Path.Path
> = Effect.fn("TestPnpm.devEngines")(function* (root) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const text = yield* fs.readFileString(path.join(root, "package.json"));
  const { devEngines } = yield* Schema.decodeEffect(Manifest)(text);
  return { packageManager: { ...devEngines.packageManager, onFail: "ignore" } };
});
