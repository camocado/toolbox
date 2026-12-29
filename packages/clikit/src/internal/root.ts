import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Predicate from "effect/Predicate";
import * as CliKitError from "../CliKitError.ts";

/** The directory the CLI was run in. Node throws `ENOENT` when it has been deleted. */
const currentDirectory = Path.Path.pipe(
  Effect.map((path) => path.resolve()),
  Effect.catchDefect((defect) =>
    Predicate.hasProperty(defect, "code") && defect.code === "ENOENT"
      ? CliKitError.CurrentFolderDeleted.make({})
      : Effect.die(defect),
  ),
);

/** `dir` as a real path when it can be resolved. */
const realOrGiven = Effect.fnUntraced(function* (dir: string) {
  const fs = yield* FileSystem.FileSystem;
  return yield* fs.realPath(dir).pipe(Effect.orElseSucceed(() => dir));
});

/**
 * The directory the CLI was run in, as a real path when it can be resolved.
 *
 * @internal
 */
export const here = Effect.flatMap(currentDirectory, realOrGiven);

/**
 * The nearest ancestor of the current directory, itself included, holding
 * `marker`, as a real path; when none holds it, the directory the CLI was run
 * in. A directory that can't be checked, such as one it can't read, holds no
 * marker, and the search goes on above it. One whose real path can't be
 * resolved falls back to where the CLI was run: showing paths fails a run only
 * when that directory has been deleted.
 *
 * @internal
 */
export const find = Effect.fnUntraced(function* (marker: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const cwd = yield* currentDirectory;
  const search = Effect.gen(function* () {
    let current = cwd;
    for (;;) {
      const marked = yield* fs
        .exists(path.join(current, marker))
        .pipe(Effect.orElseSucceed(() => false));
      if (marked) {
        return yield* fs.realPath(current);
      }
      const parent = path.dirname(current);
      if (parent === current) {
        return yield* realOrGiven(cwd);
      }
      current = parent;
    }
  });
  return yield* search.pipe(Effect.catch(() => realOrGiven(cwd)));
});
