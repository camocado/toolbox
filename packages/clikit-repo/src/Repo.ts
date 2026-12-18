/**
 * The Repo a CLI is working in: its root and its packages.
 *
 * @since 1.0.0
 */
import {
  Context,
  Effect,
  FileSystem,
  Glob,
  Layer,
  Option,
  Path,
  type PlatformError,
  Schema,
} from "effect";
import { CliError } from "effect/cli";
import * as CliKit from "@camocado/clikit/CliKit";
import type * as CliKitError from "@camocado/clikit/CliKitError";
import * as Draft from "@camocado/clikit/Draft";
import * as PackageJson from "./PackageJson.ts";
import type * as PackageManager from "./PackageManager.ts";
import * as Toolchain from "./Toolchain.ts";

const TypeId = "~@camocado/clikit-repo/Repo";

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
 * A name no package in the Repo has.
 *
 * @category errors
 * @since 1.0.0
 */
export class UnknownPackage extends Schema.TaggedError<UnknownPackage>(`${TypeId}/UnknownPackage`)(
  "UnknownPackage",
  {
    /** The name given. */
    packageName: Schema.String,
    /** The name of every package in the Repo. */
    available: Schema.Array(Schema.String),
  },
) {
  readonly [TypeId] = TypeId;

  override get message() {
    return `no package in the Repo is named ${this.packageName}. Available: ${this.available.join(", ")}`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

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
  /** The package whose `package.json` name is `name`. */
  readonly find: (name: string) => Effect.Effect<Package, ReadError | UnknownPackage, Draft.Draft>;
  /** The package `file`, an absolute path, is in: the deepest whose folder holds it. */
  readonly containing: (
    file: string,
  ) => Effect.Effect<Option.Option<Package>, ReadError, Draft.Draft>;
}

/**
 * The Repo a CLI is working in.
 *
 * **Example** (The apps in a Repo that keeps them in `apps/`)
 *
 * ```ts
 * import { Effect } from "effect"
 * import * as Repo from "@camocado/clikit-repo/Repo"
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
export class Repo extends Context.Service<Repo, Service>()("@camocado/clikit-repo/Repo") {}

/**
 * Builds `Repo` at CliKit's `Root`, on the `Toolchain` that lists its packages.
 *
 * @category constructors
 * @since 1.0.0
 */
export const make = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const toolchain = yield* Toolchain.Toolchain;
  // Package managers list real paths, so the root has to be one to match them.
  const root = yield* fs.realPath(yield* CliKit.Root);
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
    const found = yield* Effect.forEach([root, ...dirs.filter((dir) => dir !== root)], (dir) =>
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
    );
    return found.flat();
  }).pipe(Effect.withSpan("Repo.packages"));

  return Repo.of({
    root,
    packages,
    find: Effect.fn("Repo.find")(function* (name) {
      const all = yield* packages;
      const found = all.find(({ manifest }) => manifest.name === name);
      return (
        found ??
        (yield* new UnknownPackage({
          packageName: name,
          available: all.flatMap(({ manifest }) => manifest.name ?? []).sort(),
        }))
      );
    }),
    containing: Effect.fn("Repo.containing")(function* (file) {
      const holding = (yield* packages).filter(({ dir }) => {
        const relative = path.relative(dir, file);
        return (
          relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative)
        );
      });
      return Option.fromUndefinedOr(holding.sort((a, b) => b.dir.length - a.dir.length)[0]);
    }),
  });
});

/**
 * The Repo at CliKit's `Root`.
 *
 * @category layers
 * @since 1.0.0
 */
export const layer = Layer.effect(Repo, make);
