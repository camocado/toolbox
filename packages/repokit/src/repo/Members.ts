/**
 * The Repo's packages as repokit sees them: the library's, each told apart as
 * the root or a package, with its build config.
 */
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import type * as PlatformError from "effect/PlatformError";
import type * as Schema from "effect/Schema";
import type * as CliKitError from "@camocado/clikit/CliKitError";
import * as Draft from "@camocado/clikit/Draft";
import * as LibraryRepo from "@camocado/clikit/repo/Repo";
import * as PackageJson from "@camocado/clikit/repo/PackageJson";
import type * as PackageManager from "@camocado/clikit/repo/PackageManager";
import * as Toolchain from "@camocado/clikit/repo/Toolchain";
import * as Manifest from "./Manifest.ts";
import * as RepoError from "./RepoError.ts";
import { BUILD_CONFIG } from "./internal/buildConfig.ts";
import { fileSystemFailed } from "./internal/fileSystem.ts";
import * as Rename from "./internal/rename.ts";
import * as SourceFiles from "./internal/sourceFiles.ts";

/** One of the Repo's packages, or its root. */
export interface Member {
  /** Absolute; the Repo's `root` for the root itself. */
  readonly dir: string;
  /** Whether it is the repo root or a package. */
  readonly kind: "root" | "package";
  /** Every Workspace pattern that matches it; none for the root, and for one this run created. */
  readonly patterns: ReadonlyArray<string>;
  /** The manifest's exact contents. */
  readonly json: Schema.JsonObject;
  /** The fields of `json` repokit reads. */
  readonly manifest: Manifest.Manifest;
  /** Whether it has a `tsconfig.build.json`. */
  readonly hasBuildConfig: boolean;
}

/**
 * Failures reading the Repo.
 */
export type LoadError =
  | RepoError.FileSystemFailed
  | RepoError.InvalidManifest
  | CliKitError.ProcessFailed
  | PackageJson.InvalidPackageJson
  | PackageManager.InvalidWorkspace
  | PackageManager.UnexpectedOutput
  // What `RepoError.draftFailed` can't name a path for.
  | PlatformError.PlatformError;

/** The shape of the `Members` service. */
export interface Service {
  /** Absolute path of the repo root, with symlinks resolved. */
  readonly root: string;
  /** The Workspace patterns the Repo lists its packages with, in order, less those that exclude. */
  readonly patterns: Effect.Effect<ReadonlyArray<string>, LoadError, Draft.Draft>;
  /** The Repo's catalogs, and the file they are in. */
  readonly catalogs: Effect.Effect<PackageManager.Catalogs, LoadError, Draft.Draft>;
  /** The Repo's overrides, and the file they are in. */
  readonly overrides: Effect.Effect<PackageManager.Overrides, LoadError, Draft.Draft>;
  /** The folder the files repokit copies are in, absolute. */
  readonly templatesDir: string;
  /** Every member as this run has left it, the root included. */
  readonly all: Effect.Effect<ReadonlyArray<Member>, LoadError, Draft.Draft>;
  /** The package in `dir`, such as one this run created, which isn't listed yet. */
  readonly at: (dir: string) => Effect.Effect<Member, LoadError, Draft.Draft>;
  /** Every source file a Repo-wide rename may touch, absolute, less those this run removed. */
  readonly sources: Effect.Effect<ReadonlyArray<string>, RepoError.FileSystemFailed, Draft.Draft>;
}

/**
 * What `Members` adds to the library's packages.
 */
export interface Options {
  /**
   * Where the files repokit copies are: in `build`, those it keeps in a public
   * CLI, and in `starters`, a Starter for each kind of package.
   */
  readonly templatesDir: string;
  /** Every source file on the disk a Repo-wide rename may touch, absolute. */
  readonly sources: Effect.Effect<ReadonlyArray<string>, RepoError.FileSystemFailed>;
}

/**
 * The Repo's packages, read through the run's Draft.
 *
 * @effect-expect-leaking Draft
 */
export class Members extends Context.Service<Members, Service>()("@camocado/repokit/Members") {}

/** Builds the `Members` service over CliKit's `Repo` and `Toolchain`. */
export const make = Effect.fnUntraced(function* (options: Options) {
  const { templatesDir } = options;
  const path = yield* Path.Path;
  const repo = yield* LibraryRepo.Repo;
  const toolchain = yield* Toolchain.Toolchain;
  const { root } = repo;

  const memberOf = Effect.fnUntraced(function* (one: {
    readonly dir: string;
    readonly json: Schema.JsonObject;
    readonly patterns: ReadonlyArray<string>;
  }) {
    const { dir, json, patterns } = one;
    const draft = yield* Draft.Draft;
    const buildConfig = path.join(dir, BUILD_CONFIG);
    return {
      dir,
      kind: dir === root ? "root" : "package",
      patterns,
      json,
      manifest: yield* Manifest.decode({ json, path: path.join(dir, "package.json") }),
      hasBuildConfig: yield* draft
        .exists(buildConfig)
        .pipe(fileSystemFailed({ operation: "stat", path: buildConfig })),
    } satisfies Member;
  });

  return Members.of({
    root,
    patterns: toolchain.patterns.pipe(
      Effect.map((patterns) => patterns.filter((pattern) => !pattern.startsWith("!"))),
      RepoError.draftFailed,
    ),
    catalogs: toolchain.catalogs.pipe(RepoError.draftFailed),
    overrides: toolchain.overrides.pipe(RepoError.draftFailed),
    templatesDir,
    all: repo.packages.pipe(
      Effect.flatMap((packages) => Effect.forEach(packages, memberOf, { concurrency: 1 })),
      RepoError.draftFailed,
      Effect.withSpan("Members.all"),
    ),
    at: Effect.fn("Members.at")(function* (dir) {
      const { json } = yield* PackageJson.read(path.join(dir, "package.json"));
      return yield* memberOf({ dir, json, patterns: [] });
    }, RepoError.draftFailed),
    sources: Effect.gen(function* () {
      const draft = yield* Draft.Draft;
      const files = yield* options.sources;
      return yield* Effect.filter(files, (file) =>
        draft.exists(file).pipe(fileSystemFailed({ operation: "stat", path: file })),
      );
    }).pipe(Effect.withSpan("Members.sources")),
  });
});

/** `Members` over the source files it is given. */
export const layer = (options: Options) => Layer.effect(Members, make(options));

/**
 * `Members` over the source files on the disk.
 */
export const layerFileSystem = (options: Pick<Options, "templatesDir">) =>
  Layer.effect(
    Members,
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const { root } = yield* LibraryRepo.Repo;
      const resolved = (dir: string) =>
        fs.realPath(dir).pipe(fileSystemFailed({ operation: "resolve", path: dir }));
      return yield* make({
        templatesDir: yield* resolved(options.templatesDir),
        sources: SourceFiles.filesIn({
          dir: root,
          prune: Rename.REPO_PRUNE,
          extensions: Rename.REPO_EXTENSIONS,
        }).pipe(
          Effect.map((files) => files.map((file) => path.join(root, file))),
          Effect.provideService(FileSystem.FileSystem, fs),
          Effect.withSpan("Members.filesOnDisk"),
        ),
      });
    }),
  );
