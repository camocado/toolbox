/**
 * The Repo a CLI is working in: its root and its packages.
 *
 * @since 1.0.0
 */
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Glob from "effect/Glob";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import type * as PlatformError from "effect/PlatformError";
import * as CliKit from "../CliKit.ts";
import type * as CliKitError from "../CliKitError.ts";
import * as Draft from "../Draft.ts";
import * as PackageJson from "./PackageJson.ts";
import type * as PackageManager from "./PackageManager.ts";
import * as Toolchain from "./Toolchain.ts";

/**
 * One package in the Repo.
 *
 * @category models
 * @since 1.0.0
 */
export interface Package extends PackageJson.Decoded {
  /** Its folder, absolute. */
  readonly dir: string;
  /** Every Workspace pattern that matches it, such as `packages/*`, in order; none for the root. */
  readonly patterns: ReadonlyArray<string>;
}

/**
 * Failures reading the Repo's packages.
 *
 * @category errors
 * @since 1.0.0
 */
export type ReadError =
  | CliKitError.ProcessFailed
  | PackageJson.InvalidPackageJson
  | PackageManager.InvalidWorkspace
  | PackageManager.UnexpectedOutput
  | PlatformError.PlatformError;

/**
 * The shape of the `Repo` service.
 *
 * @category models
 * @since 1.0.0
 */
export interface Service {
  /** The Repo's root, absolute, with symlinks resolved. */
  readonly root: string;
  /**
   * Every package in the Repo, the root's first. Which there are is listed
   * once; each manifest is read as the run has left it, and a package whose
   * manifest the run removed is left out.
   */
  readonly packages: Effect.Effect<ReadonlyArray<Package>, ReadError, Draft.Draft>;
}

/**
 * The Repo a CLI is working in.
 *
 * **Example** (The apps in a Repo that keeps them in `apps/`)
 *
 * ```ts
 * import * as Effect from "effect/Effect"
 * import * as Repo from "@camocado/clikit/repo/Repo"
 *
 * const apps = Effect.gen(function* () {
 *   const repo = yield* Repo.Repo
 *   return (yield* repo.packages).filter(({ patterns }) => patterns.includes("apps/*"))
 * })
 * ```
 *
 * @effect-expect-leaking Draft
 * @category services
 * @since 1.0.0
 */
export class Repo extends Context.Service<Repo, Service>()("@camocado/clikit/repo/Repo") {}

const make = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const toolchain = yield* Toolchain.Toolchain;
  // Package managers list real paths, so the root has to be one to match them.
  const root = yield* Effect.flatMap(CliKit.Root, (dir) => fs.realPath(dir));
  const listed = yield* Effect.cached(toolchain.packages);

  const packages = Effect.gen(function* () {
    const draft = yield* Draft.Draft;
    const patterns = (yield* toolchain.patterns).filter((pattern) => !pattern.startsWith("!"));
    const patternsOf = (dir: string) => {
      const relative = path.relative(root, dir).split(path.sep).join("/");
      return dir === root
        ? []
        : patterns.filter((pattern) =>
            Glob.match(Glob.make(pattern.replace(/^\.\/|\/$/g, "")), relative),
          );
    };
    const dirs = yield* listed;
    const found = yield* Effect.forEach(
      [root, ...dirs.filter((dir) => dir !== root)],
      (dir) =>
        Effect.gen(function* () {
          const file = path.join(dir, "package.json");
          return (yield* draft.exists(file))
            ? [
                {
                  dir,
                  patterns: patternsOf(dir),
                  ...(yield* PackageJson.read(file)),
                } satisfies Package,
              ]
            : [];
        }),
      { concurrency: 1 },
    );
    return found.flat();
  }).pipe(Effect.withSpan("Repo.packages"));

  return Repo.of({
    root,
    packages,
  });
});

/**
 * The Repo at CliKit's `Root`, on the `Toolchain` that lists its packages.
 *
 * @category layers
 * @since 1.0.0
 */
export const layer = Layer.effect(Repo, make);
