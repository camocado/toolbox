/**
 * Finding and reading source files on the disk.
 */
import { Effect, FileSystem, Path, PathFilter } from "effect";
import { fileSystemFailed } from "./file-system.ts";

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
    .pipe(fileSystemFailed("read", dir));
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
    texts.set(file, yield* fs.readFileString(full).pipe(fileSystemFailed("read", full)));
  }
  return texts;
});

/**
 * The `/`-separated path, inside `dir`, of each directory named in `names`,
 * but of nothing inside one: `x/**` would include `x`.
 *
 * @internal
 */
export const directoriesIn = Effect.fnUntraced(function* (options: {
  readonly dir: string;
  readonly names: ReadonlySet<string>;
}) {
  const { dir, names } = options;
  const fs = yield* FileSystem.FileSystem;
  return yield* fs
    .glob(PathFilter.select([`**/${anyOf(names)}`, `!**/${anyOf(names)}/**/*`], { dot: true }), {
      root: dir,
    })
    .pipe(fileSystemFailed("read", dir));
});
