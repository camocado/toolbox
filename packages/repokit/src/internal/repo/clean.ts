/**
 * What `ai-doc clean` deletes: all that is in the inbox, outbox and temp
 * folders of `ai-docs/` and of each area, `work/<area>/`.
 *
 * Read from the disk rather than through the Draft, which can't tell a symlink
 * from what it leads to. No symlink is followed, to a folder or an area either.
 */
import * as Array from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Order from "effect/Order";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as Draft from "@camocado/clikit/Draft";
import { fileSystemFailed } from "./fileSystem.ts";
import type * as RepoError from "./repoError.ts";

/**
 * The folders `ai-doc clean` empties, each by the name of the flag that chooses it.
 *
 * @internal
 */
export const FOLDERS = { inbox: "_inbox", outbox: "_outbox", tmp: "_tmp" } as const;

/**
 * A folder `ai-doc clean` empties.
 *
 * @internal
 */
export type Folder = (typeof FOLDERS)[keyof typeof FOLDERS];

/**
 * Where a Repo keeps its areas, from the root.
 *
 * @internal
 */
export const AREAS_FOLDER = "work";

/**
 * Where a Repo keeps its own AI docs, from the root.
 *
 * @internal
 */
export const AI_DOCS_FOLDER = "ai-docs";

/** The one file that stays in a folder: it keeps the folder in git. */
const KEPT = ".gitkeep";

/**
 * Everything that goes: each file, and each subfolder with nothing in it.
 *
 * @internal
 */
export const Contents = Schema.Struct({
  /** Every file and symlink, absolute, however deep. */
  files: Schema.Array(Schema.String),
  /** Every subfolder that holds nothing, absolute. */
  emptyFolders: Schema.Array(Schema.String),
});
/**
 * Everything that goes: each file, and each subfolder with nothing in it.
 *
 * @internal
 */
export interface Contents extends Schema.Schema.Type<typeof Contents> {}

const merged = (all: ReadonlyArray<Contents>): Contents => ({
  files: all.flatMap(({ files }) => files),
  emptyFolders: all.flatMap(({ emptyFolders }) => emptyFolders),
});

interface Entry {
  readonly name: string;
  /** Absolute. */
  readonly path: string;
  /** A symlink to a directory isn't one. */
  readonly isDirectory: boolean;
}

/** By code point, not locale, so the order is the same on every machine. */
const byName = Order.mapInput(Order.String, (entry: Entry) => entry.name);

const entriesIn = Effect.fnUntraced(function* (dir: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const entries = yield* fs
    .readDirectoryEntries(dir)
    .pipe(fileSystemFailed({ operation: "read", path: dir }));
  return Array.sort(
    entries.map(({ name, type }): Entry => ({
      name,
      path: path.join(dir, name),
      isDirectory: type === "Directory",
    })),
    byName,
  );
});

const directoriesIn = (dir: string) =>
  Effect.map(entriesIn(dir), (entries) => entries.filter((entry) => entry.isDirectory));

const contentsOf = (
  entry: Entry,
): Effect.Effect<Contents, RepoError.FileSystemFailed, FileSystem.FileSystem | Path.Path> =>
  entry.isDirectory
    ? Effect.flatMap(entriesIn(entry.path), (entries) =>
        entries.length === 0
          ? Effect.succeed({ files: [], emptyFolders: [entry.path] })
          : Effect.map(Effect.forEach(entries, contentsOf, { concurrency: 1 }), merged),
      )
    : Effect.succeed({ files: [entry.path], emptyFolders: [] });

/**
 * Holds in the Draft the removal of everything in `folders` but each one's own
 * `.gitkeep`, and gives what that is.
 *
 * @internal
 */
export const plan = Effect.fn("Clean.plan")(function* (options: {
  readonly root: string;
  readonly folders: ReadonlyArray<Folder>;
}) {
  const draft = yield* Draft.Draft;
  const chosen: ReadonlySet<string> = new Set(options.folders);
  const atRoot = yield* directoriesIn(options.root);
  const named = (name: string) => atRoot.filter((entry) => entry.name === name);
  const areas = yield* Effect.forEach(named(AREAS_FOLDER), (work) => directoriesIn(work.path), {
    concurrency: 1,
  });
  const holders = [...named(AI_DOCS_FOLDER), ...areas.flat()];

  const inHolders = yield* Effect.forEach(holders, (holder) => directoriesIn(holder.path), {
    concurrency: 1,
  });
  const folders = inHolders.flat().filter((entry) => chosen.has(entry.name));
  const inFolders = yield* Effect.forEach(folders, (folder) => entriesIn(folder.path), {
    concurrency: 1,
  });
  const going = inFolders.flat().filter((entry) => entry.name !== KEPT);

  const contents = yield* Effect.forEach(going, contentsOf, { concurrency: 1 });
  // Whole subfolders, not each file: every read of the Draft goes through all it holds.
  yield* Effect.forEach(going, (entry) => draft.remove(entry.path), {
    concurrency: 1,
    discard: true,
  });
  return merged(contents);
});
