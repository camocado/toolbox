/**
 * The Repo a CLI is working in: its root and its packages.
 *
 * @since 1.0.0
 */
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import type * as PlatformError from "effect/PlatformError";
import * as CliKit from "../CliKit.ts";
import type * as CliKitError from "../CliKitError.ts";
import * as Draft from "../Draft.ts";
import * as PackageJson from "./PackageJson.ts";
import * as PackageManager from "./PackageManager.ts";
import * as WorkspacePattern from "./WorkspacePattern.ts";

/**
 * One package in the Repo.
 *
 * @category models
 * @since 1.0.0
 */
export interface Package extends PackageJson.Decoded {
  /** Its folder, absolute. */
  readonly dir: string;
  /**
   * Its folder from the root, with `/` between names on every machine, such as
   * `packages/widget`; `.` for the root.
   */
  readonly folder: string;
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
  /**
   * The package in `dir`, absolute, as the run has left it, whether or not the
   * package manager lists it yet: one the run has just created isn't. Fails
   * when `dir` has no `package.json`.
   */
  readonly at: (dir: string) => Effect.Effect<Package, ReadError, Draft.Draft>;
  /**
   * What `folder` is for a package in `dir`, absolute, from the path alone: for
   * one that isn't there to read, such as one a dry run would have created.
   */
  readonly folderOf: (dir: string) => string;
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
  const packageManager = yield* PackageManager.PackageManager;
  // Package managers list real paths, so the root has to be one to match them.
  const root = yield* Effect.flatMap(CliKit.Root, (dir) => fs.realPath(dir));
  const listed = yield* Effect.cached(packageManager.packages);

  const folderOf = (dir: string) => path.relative(root, dir).split(path.sep).join("/") || ".";

  const read = Effect.fnUntraced(function* (options: {
    readonly dir: string;
    /** Every one the Repo has. */
    readonly patterns: ReadonlyArray<string>;
  }) {
    const { dir, patterns } = options;
    const folder = folderOf(dir);
    return {
      dir,
      folder,
      // The root is a package whatever the patterns say, one written `.` included.
      patterns:
        folder === "."
          ? []
          : patterns.filter((pattern) => WorkspacePattern.matches({ pattern, folder })),
      ...(yield* PackageJson.read(path.join(dir, "package.json"))),
    } satisfies Package;
  });

  const packages = Effect.gen(function* () {
    const draft = yield* Draft.Draft;
    const patterns = yield* packageManager.patterns;
    const dirs = yield* listed;
    const found = yield* Effect.forEach(
      [root, ...dirs.filter((dir) => dir !== root)],
      (dir) =>
        Effect.gen(function* () {
          return (yield* draft.exists(path.join(dir, "package.json")))
            ? [yield* read({ dir, patterns })]
            : [];
        }),
      { concurrency: 1 },
    );
    return found.flat();
  }).pipe(Effect.withSpan("Repo.packages"));

  return Repo.of({
    root,
    packages,
    at: Effect.fn("Repo.at")(function* (dir) {
      return yield* read({ dir, patterns: yield* packageManager.patterns });
    }),
    folderOf,
  });
});

/**
 * The Repo at CliKit's `Root`, on the `PackageManager` that lists its packages.
 *
 * @category layers
 * @since 1.0.0
 */
export const layer = Layer.effect(Repo, make);
