import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";

/**
 * The directory the CLI was run in, as a real path when it can be resolved.
 *
 * @internal
 */
export const here = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const cwd = (yield* Path.Path).resolve();
  return yield* fs.realPath(cwd).pipe(Effect.orElseSucceed(() => cwd));
});

/**
 * The nearest ancestor of the current directory, itself included, holding
 * `marker`, as a real path; when none holds it, the directory the CLI was run
 * in. A directory that can't be checked, such as one it can't read, holds no
 * marker, and the search goes on above it. One whose real path can't be
 * resolved falls back to where the CLI was run: showing paths never fails a run.
 *
 * @internal
 */
export const find = Effect.fnUntraced(function* (marker: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const cwd = path.resolve();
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
        return yield* here;
      }
      current = parent;
    }
  });
  return yield* search.pipe(Effect.catch(() => here));
});
