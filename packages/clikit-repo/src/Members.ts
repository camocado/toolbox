/**
 * The Repo's members as this run has left them: what the planners read.
 *
 * pnpm lists the members once. From then on the list is pnpm's, plus the
 * packages a planner created and less those whose manifest the Draft removed,
 * and every file is read through the Draft, so each step of a command sees
 * what the steps before it changed.
 *
 * Paths are absolute, under the root's real path.
 *
 * @since 1.0.0
 */
import { Context, Effect, FileSystem, Layer, Path, Ref } from "effect";
import type * as CliKitError from "@camocado/clikit/CliKitError";
import * as Draft from "@camocado/clikit/Draft";
import * as Manifest from "./Manifest.ts";
import type * as RepoError from "./RepoError.ts";
import * as Settings from "./Settings.ts";
import * as Toolchain from "./Toolchain.ts";
import { BUILD_CONFIG } from "./internal/build-config.ts";
import { fileSystemFailed } from "./internal/file-system.ts";
import { fragmentPath } from "./internal/fragments.ts";
import * as Rename from "./internal/rename.ts";
import * as SettingsBlock from "./internal/settings-block.ts";
import * as SourceFiles from "./internal/source-files.ts";

/**
 * One package in the pnpm workspace: the root, a template or a package.
 *
 * @category models
 * @since 1.0.0
 */
export interface Member {
  /** Absolute; the Repo's `root` for the root itself. */
  readonly dir: string;
  /** Whether it is the repo root, a template `pkg add` copies, or a package. */
  readonly kind: "root" | "template" | "package";
  /** The manifest's exact contents. */
  readonly json: Manifest.JsonObject;
  /** The fields of `json` the CLI reads. */
  readonly manifest: Manifest.Manifest;
  /** Raw `tsconfig.build.json` text, when the file exists. */
  readonly buildConfig: string | undefined;
}

/**
 * The files every public package's own are merged with.
 *
 * @category models
 * @since 1.0.0
 */
export interface Fragments {
  /** Raw text of `fragments/tsconfig.build.json`. */
  readonly buildConfig: string;
  /** Parsed `fragments/package.public.json`. */
  readonly manifest: Manifest.JsonObject;
}

/**
 * Failures reading the Repo.
 *
 * @category errors
 * @since 1.0.0
 */
export type LoadError =
  | RepoError.FileSystemFailed
  | RepoError.InvalidManifest
  | CliKitError.ProcessFailed
  | RepoError.UnexpectedOutput;

/**
 * The shape of the `Members` service.
 *
 * @category models
 * @since 1.0.0
 */
export interface Service {
  /** Absolute path of the repo root, with symlinks resolved, as pnpm reports member paths. */
  readonly root: string;
  /** The files every public package's own are merged with. */
  readonly fragments: Fragments;
  /** Every member as this run has left it, the root included, read through the Draft. */
  readonly all: Effect.Effect<ReadonlyArray<Member>, LoadError, Draft.Draft>;
  /**
   * Every source file a Repo-wide rename may touch, absolute, as this run has
   * left them: those on the disk and in the packages it created, less those it removed.
   */
  readonly sources: Effect.Effect<ReadonlyArray<string>, RepoError.FileSystemFailed, Draft.Draft>;
  /** Counts the package a planner is creating as a member from here on. */
  readonly add: (created: Created) => Effect.Effect<void>;
}

/**
 * A package a planner is creating.
 *
 * @category models
 * @since 1.0.0
 */
export interface Created {
  /** Its directory, absolute. */
  readonly dir: string;
  /** Its source files, absolute. */
  readonly sources: ReadonlyArray<string>;
}

/**
 * What `Members` is built over: the Repo as it is on the disk.
 *
 * @category models
 * @since 1.0.0
 */
export interface Options {
  /** Absolute, with symlinks resolved. */
  readonly root: string;
  /**
   * Where the templates are: a member in it is a template. Absolute, with
   * symlinks resolved; none for a CLI without templates.
   */
  readonly templatesDir?: string | undefined;
  /** The files every public package's own are merged with. */
  readonly fragments: Fragments;
  /** The directory of every member, as pnpm lists them. */
  readonly listed: Effect.Effect<ReadonlyArray<string>, LoadError>;
  /** Every source file on the disk a Repo-wide rename may touch, absolute. */
  readonly sources: Effect.Effect<ReadonlyArray<string>, RepoError.FileSystemFailed>;
}

/**
 * The Repo's members as this run has left them.
 *
 * **Example** (The names of every package)
 *
 * ```ts
 * import { Effect } from "effect"
 * import * as Members from "@camocado/clikit-repo/Members"
 *
 * const names = Effect.gen(function* () {
 *   const members = yield* Members.Members
 *   return (yield* members.all).map((member) => member.manifest.name)
 * })
 * ```
 *
 * @category services
 * @since 1.0.0
 */
export class Members extends Context.Service<Members, Service>()("@camocado/clikit-repo/Members") {}

/**
 * Builds `Members` over the directories pnpm lists.
 *
 * **Details**
 *
 * `listed` runs at most once, the first time the members are read, so a
 * command that never reads them never runs pnpm.
 *
 * @category constructors
 * @since 1.0.0
 */
export const make = Effect.fnUntraced(function* (options: Options) {
  const { root, templatesDir, fragments } = options;
  const path = yield* Path.Path;
  const listed = yield* Effect.cached(options.listed);
  const created = yield* Ref.make<ReadonlyArray<Created>>([]);

  const kindOf = (dir: string): Member["kind"] =>
    dir === root
      ? "root"
      : templatesDir === undefined || path.relative(templatesDir, dir).startsWith("..")
        ? "package"
        : "template";

  const all = Effect.gen(function* () {
    const draft = yield* Draft.Draft;
    const readIfExists = Effect.fnUntraced(function* (file: string) {
      return (yield* draft.exists(file).pipe(fileSystemFailed("stat", file)))
        ? yield* draft.readFileString(file).pipe(fileSystemFailed("read", file))
        : undefined;
    });
    const members: Array<Member> = [];
    const createdDirs = (yield* Ref.get(created)).map(({ dir }) => dir);
    for (const dir of new Set([...(yield* listed), ...createdDirs])) {
      const file = path.join(dir, "package.json");
      const text = yield* readIfExists(file);
      if (text !== undefined) {
        members.push({
          dir,
          kind: kindOf(dir),
          ...(yield* Manifest.decodeText(text, file)),
          buildConfig: yield* readIfExists(path.join(dir, BUILD_CONFIG)),
        });
      }
    }
    return members;
  }).pipe(Effect.withSpan("Members.all"));

  const sources = Effect.gen(function* () {
    const draft = yield* Draft.Draft;
    const inCreated = (yield* Ref.get(created)).flatMap((one) => one.sources);
    return yield* Effect.filter(new Set([...(yield* options.sources), ...inCreated]), (file) =>
      draft.exists(file).pipe(fileSystemFailed("stat", file)),
    );
  }).pipe(Effect.withSpan("Members.sources"));

  return Members.of({
    root,
    fragments,
    all,
    sources,
    add: (one) => Ref.update(created, (all) => [...all, one]),
  });
});

/**
 * `Members` over a member list and files read some other way than from the disk.
 *
 * **When to use**
 *
 * Use in a test, over a Repo in memory. A CLI uses `layerFileSystem`.
 *
 * @category layers
 * @since 1.0.0
 */
export const layer = (options: Options) => Layer.effect(Members, make(options));

/**
 * Where a Repo on the disk is.
 *
 * @category models
 * @since 1.0.0
 */
export interface FileSystemOptions {
  /** The Repo's root. A symlink is resolved, since pnpm reports real paths. */
  readonly root: string;
  /**
   * The directory of the templates the CLI ships, absolute, each a directory
   * with a `package.json`; none for a CLI that adds no packages.
   */
  readonly templatesDir?: string | undefined;
}

/**
 * `Members` over the Repo on the disk: pnpm lists its packages, and every file
 * is read through the Draft.
 *
 * **When to use**
 *
 * Use in a CLI that only reads the Repo. `Repo.layer` provides `Members` too,
 * beside the planners, and finds the root.
 *
 * **Example** (The public scope of a Repo)
 *
 * ```ts
 * import { Effect, Layer } from "effect"
 * import * as Draft from "@camocado/clikit/Draft"
 * import * as Members from "@camocado/clikit-repo/Members"
 * import * as Toolchain from "@camocado/clikit-repo/Toolchain"
 *
 * const publicScope = Effect.gen(function* () {
 *   const members = yield* Members.Members
 *   return Members.settingsOf(yield* members.all).publicScope
 * }).pipe(
 *   Effect.provide(
 *     Layer.merge(
 *       Members.layerFileSystem({ root: "." }).pipe(Layer.provide(Toolchain.layer)),
 *       Draft.layerFileSystem
 *     )
 *   )
 * )
 * ```
 *
 * @category layers
 * @since 1.0.0
 */
export const layerFileSystem = (options: FileSystemOptions) =>
  Layer.effect(
    Members,
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const toolchain = yield* Toolchain.Toolchain;
      const resolved = (dir: string) => fs.realPath(dir).pipe(fileSystemFailed("resolve", dir));
      const readFragment = Effect.fnUntraced(function* (name: string) {
        const file = fragmentPath({ path, name });
        return { file, text: yield* fs.readFileString(file).pipe(fileSystemFailed("read", file)) };
      });

      const root = yield* resolved(options.root);
      const publicManifest = yield* readFragment("package.public.json");
      return yield* make({
        root,
        templatesDir:
          options.templatesDir === undefined ? undefined : yield* resolved(options.templatesDir),
        fragments: {
          buildConfig: (yield* readFragment(BUILD_CONFIG)).text,
          manifest: (yield* Manifest.decodeText(publicManifest.text, publicManifest.file)).json,
        },
        listed: toolchain.listMembers(root),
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

/**
 * The Repo's settings, from its root's manifest; no setting is set when it has
 * no settings block.
 *
 * @category getters
 * @since 1.0.0
 */
export const settingsOf = (members: ReadonlyArray<Member>): Settings.Settings =>
  members.find((member) => member.kind === "root")?.manifest[Settings.KEY] ?? SettingsBlock.empty;
