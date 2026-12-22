/**
 * Finding and reading source files on the disk.
 */
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as PathFilter from "effect/PathFilter";
import { fileSystemFailed } from "./fileSystem.ts";

/** `{a,b}`: one glob segment matching any of `names`; a single name as itself, which braces don't expand. */
const anyOf = (names: Iterable<string>) => {
  const all = [...names];
  return all.length === 1 ? (all[0] ?? "") : `{${all.join(",")}}`;
};

/**
 * Which files to find.
 *
 * @internal
 */
export interface Options {
  /** Absolute. */
  readonly dir: string;
  /** The names of directories never read. */
  readonly prune: ReadonlySet<string>;
  /** Each with its dot, such as `.ts`. */
  readonly extensions: ReadonlyArray<string>;
}

/**
 * The `/`-separated path, inside `dir`, of each file with one of `extensions`.
 *
 * @internal
 */
export const filesIn = Effect.fnUntraced(function* (options: Options) {
  const { dir, prune, extensions } = options;
  const fs = yield* FileSystem.FileSystem;
  return yield* fs
    .glob(
      PathFilter.select(
        [`**/*.${anyOf(extensions.map((extension) => extension.slice(1)))}`, `!**/${anyOf(prune)}`],
        { dot: true },
      ),
      { root: dir },
    )
    .pipe(fileSystemFailed({ operation: "read", path: dir }));
});

/**
 * The text of each file `filesIn` finds, keyed by its path.
 *
 * @internal
 */
export const textsIn = Effect.fnUntraced(function* (options: Options) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const texts = new Map<string, string>();
  for (const file of yield* filesIn(options)) {
    const full = path.join(options.dir, file);
    const text = yield* fs
      .readFileString(full)
      .pipe(fileSystemFailed({ operation: "read", path: full }));
    texts.set(file, text);
  }
  return texts;
});
