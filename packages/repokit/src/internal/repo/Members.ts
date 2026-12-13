/**
 * The Repo's packages as repokit sees them: the library's, each told apart as
 * the root, a template or a package, with its build config.
 */
import {
  Context,
  Effect,
  FileSystem,
  Layer,
  Option,
  Path,
  type PlatformError,
  type Schema,
} from "effect";
import type * as CliKitError from "@camocado/clikit/CliKitError";
import * as Draft from "@camocado/clikit/Draft";
import { Repo as LibraryRepo } from "@camocado/clikit-repo";
import * as PackageJson from "@camocado/clikit-repo/PackageJson";
import type * as PackageManager from "@camocado/clikit-repo/PackageManager";
import * as Toolchain from "@camocado/clikit-repo/Toolchain";
import * as Manifest from "./Manifest.ts";
import * as RepoError from "./RepoError.ts";
import { BUILD_CONFIG } from "./build-config.ts";
import { fileSystemFailed } from "./file-system.ts";
import { fragmentPath } from "./fragments.ts";
import * as Rename from "./rename.ts";
import * as SourceFiles from "./source-files.ts";

/** @internal */
export interface Member {
  /** Absolute; the Repo's `root` for the root itself. */
  readonly dir: string;
  /** Whether it is the repo root, a template `pkg add` copies, or a package. */
  readonly kind: "root" | "template" | "package";
  /** The Workspace pattern that matched it; none for the root, and for one this run created. */
  readonly pattern: Option.Option<string>;
  /** The manifest's exact contents. */
  readonly json: Schema.JsonObject;
  /** The fields of `json` repokit reads. */
  readonly manifest: Manifest.Manifest;
  /** Whether it has a `tsconfig.build.json`. */
  readonly hasBuildConfig: boolean;
}

/**
 * The files every public package's own are merged with.
 *
 * @internal
 */
export interface Fragments {
  /** Raw text of `fragments/tsconfig.build.json`. */
  readonly buildConfig: string;
  /** Parsed `fragments/package.public.json`. */
  readonly manifest: Schema.JsonObject;
}

/**
 * Failures reading the Repo.
 *
 * @internal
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

/** @internal */
export interface Service {
  /** Absolute path of the repo root, with symlinks resolved. */
  readonly root: string;
  readonly fragments: Fragments;
  /** The Workspace patterns the Repo lists its packages with, in order, less those that exclude. */
  readonly patterns: Effect.Effect<ReadonlyArray<string>, LoadError, Draft.Draft>;
  /** Whether `dir`, absolute, is the folder repokit's templates are in, or is inside it. */
  readonly inTemplates: (dir: string) => boolean;
  /** Every member as this run has left it, the root included. */
  readonly all: Effect.Effect<ReadonlyArray<Member>, LoadError, Draft.Draft>;
  /** The package in `dir`, such as one this run created, which isn't listed yet. */
  readonly at: (dir: string) => Effect.Effect<Member, LoadError, Draft.Draft>;
  /** Every source file a Repo-wide rename may touch, absolute, less those this run removed. */
  readonly sources: Effect.Effect<ReadonlyArray<string>, RepoError.FileSystemFailed, Draft.Draft>;
}

/**
 * What `Members` adds to the library's packages.
 *
 * @internal
 */
export interface Options {
  /** Where the templates are: a package in it is a template. */
  readonly templatesDir?: string | undefined;
  readonly fragments: Fragments;
  /** Every source file on the disk a Repo-wide rename may touch, absolute. */
  readonly sources: Effect.Effect<ReadonlyArray<string>, RepoError.FileSystemFailed>;
}

/**
 * @effect-expect-leaking Draft
 * @internal
 */
export class Members extends Context.Service<Members, Service>()(
  "@camocado/repokit/internal/repo/Members",
) {}

/** @internal */
export const make = Effect.fnUntraced(function* (options: Options) {
  const { templatesDir, fragments } = options;
  const path = yield* Path.Path;
  const repo = yield* LibraryRepo.Repo;
  const toolchain = yield* Toolchain.Toolchain;
  const { root } = repo;
  const inTemplates = (dir: string) =>
    templatesDir !== undefined && !path.relative(templatesDir, dir).startsWith("..");

  const memberOf = Effect.fnUntraced(function* (one: {
    readonly dir: string;
    readonly json: Schema.JsonObject;
    readonly pattern: Option.Option<string>;
  }) {
    const { dir, json, pattern } = one;
    const draft = yield* Draft.Draft;
    const buildConfig = path.join(dir, BUILD_CONFIG);
    return {
      dir,
      kind: dir === root ? "root" : inTemplates(dir) ? "template" : "package",
      pattern,
      json,
      manifest: yield* Manifest.decode(json, path.join(dir, "package.json")),
      hasBuildConfig: yield* draft.exists(buildConfig).pipe(fileSystemFailed("stat", buildConfig)),
    } satisfies Member;
  });

  return Members.of({
    root,
    fragments,
    patterns: toolchain.patterns.pipe(
      Effect.map((patterns) => patterns.filter((pattern) => !pattern.startsWith("!"))),
      RepoError.draftFailed,
    ),
    inTemplates,
    all: repo.packages.pipe(
      Effect.flatMap((packages) => Effect.forEach(packages, memberOf)),
      RepoError.draftFailed,
      Effect.withSpan("Members.all"),
    ),
    at: Effect.fn("Members.at")(function* (dir) {
      const { json } = yield* PackageJson.read(path.join(dir, "package.json"));
      return yield* memberOf({ dir, json, pattern: Option.none() });
    }, RepoError.draftFailed),
    sources: Effect.gen(function* () {
      const draft = yield* Draft.Draft;
      return yield* Effect.filter(yield* options.sources, (file) =>
        draft.exists(file).pipe(fileSystemFailed("stat", file)),
      );
    }).pipe(Effect.withSpan("Members.sources")),
  });
});

/** @internal */
export const layer = (options: Options) => Layer.effect(Members, make(options));

/**
 * `Members` with repokit's fragments, over the source files on the disk.
 *
 * @internal
 */
export const layerFileSystem = (options: Pick<Options, "templatesDir">) =>
  Layer.effect(
    Members,
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const { root } = yield* LibraryRepo.Repo;
      const resolved = (dir: string) => fs.realPath(dir).pipe(fileSystemFailed("resolve", dir));
      const read = (name: string) => {
        const file = fragmentPath({ path, name });
        return fs.readFileString(file).pipe(fileSystemFailed("read", file));
      };
      return yield* make({
        templatesDir:
          options.templatesDir === undefined ? undefined : yield* resolved(options.templatesDir),
        fragments: {
          buildConfig: yield* read(BUILD_CONFIG),
          manifest: yield* RepoError.decodeManifestText(
            yield* read("package.public.json"),
            fragmentPath({ path, name: "package.public.json" }),
          ),
        },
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
