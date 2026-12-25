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
 * Where a package is: one folder, by its path on the disk and its path in the
 * Repo.
 *
 * **Details**
 *
 * Read and write files with `absolute`, and show a person `relative`.
 *
 * **Gotchas**
 *
 * Tell whether two packages are the same by one of the paths: `===` on two
 * `Dir`s compares the objects.
 *
 * @category models
 * @since 1.0.0
 */
export interface Dir {
  /** From the top of the disk, as the platform writes a path. */
  readonly absolute: string;
  /**
   * From the Repo's root, with `/` between names on every machine, such as
   * `packages/widget`; `.` for the root.
   */
  readonly relative: string;
}

/**
 * One package in the Repo.
 *
 * @category models
 * @since 1.0.0
 */
export interface Package extends PackageJson.Decoded {
  /** Where it is. */
  readonly dir: Dir;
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
   * The package at the path `absolute`, as the run has left it, whether or not
   * the package manager lists it yet: one the run has just created isn't. Fails
   * when there is no `package.json` there.
   */
  readonly at: (absolute: string) => Effect.Effect<Package, ReadError, Draft.Draft>;
  /**
   * What `dir` is for a package at the path `absolute`, from the path alone: for
   * one that isn't there to read, such as one a dry run would have created.
   */
  readonly dirOf: (absolute: string) => Dir;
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

  const dirOf = (absolute: string): Dir => ({
    absolute,
    relative: path.relative(root, absolute).split(path.sep).join("/") || ".",
  });

  const read = Effect.fnUntraced(function* (options: {
    readonly absolute: string;
    /** Every one the Repo has. */
    readonly patterns: ReadonlyArray<string>;
  }) {
    const { absolute, patterns } = options;
    const dir = dirOf(absolute);
    return {
      dir,
      // The root is a package whatever the patterns say, one written `.` included.
      patterns:
        dir.relative === "."
          ? []
          : patterns.filter((pattern) => WorkspacePattern.matches({ pattern, dir })),
      ...(yield* PackageJson.read(path.join(absolute, "package.json"))),
    } satisfies Package;
  });

  const packages = Effect.gen(function* () {
    const draft = yield* Draft.Draft;
    const patterns = yield* packageManager.patterns;
    const dirs = yield* listed;
    const found = yield* Effect.forEach(
      [root, ...dirs.filter((dir) => dir !== root)],
      (absolute) =>
        Effect.gen(function* () {
          return (yield* draft.exists(path.join(absolute, "package.json")))
            ? [yield* read({ absolute, patterns })]
            : [];
        }),
      { concurrency: 1 },
    );
    return found.flat();
  }).pipe(Effect.withSpan("Repo.packages"));

  return Repo.of({
    root,
    packages,
    at: Effect.fn("Repo.at")(function* (absolute) {
      return yield* read({ absolute, patterns: yield* packageManager.patterns });
    }),
    dirOf,
  });
});

/**
 * The Repo at CliKit's `Root`, on the `PackageManager` that lists its packages.
 *
 * @category layers
 * @since 1.0.0
 */
export const layer = Layer.effect(Repo, make);
