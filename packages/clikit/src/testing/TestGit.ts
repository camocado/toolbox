/**
 * A `Git` that reads the `.gitignore` files of a Repo in memory, for testing
 * code that asks which files git keeps without a git repository.
 *
 * @since 1.0.0
 */
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as IgnoreFile from "effect/IgnoreFile";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as PathFilter from "effect/PathFilter";
import type * as PlatformError from "effect/PlatformError";
import * as CliKit from "../CliKit.ts";
import * as Git from "../repo/Git.ts";
import * as GitFiles from "../repo/internal/gitFiles.ts";

const make = Effect.gen(function* () {
  const root = yield* CliKit.Root;
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;

  /** The files git would keep in `folder`, from the root, where `above` is what the folders over it ignore. */
  const keptIn = Effect.fnUntraced(function* (
    folder: string,
    above: PathFilter.PathFilter,
  ): Effect.fn.Return<ReadonlyArray<string>, PlatformError.PlatformError> {
    const entries = yield* fs.readDirectoryEntries(path.join(root, folder));
    const has = (name: string) => entries.some((entry) => entry.name === name);
    if (folder !== "" && has(".git")) {
      return yield* Effect.die(
        new Error(`TestGit doesn't support a git repository inside the Repo, "${folder}"`),
      );
    }
    const own = has(".gitignore")
      ? yield* fs.readFileString(path.join(root, folder, ".gitignore"))
      : "";
    const ignored = PathFilter.concat(above, IgnoreFile.gitignore(own, { scope: folder }));
    const kept = yield* Effect.forEach(
      entries.filter(({ name }) => name !== ".git"),
      ({ name, type }) => {
        const entry = folder === "" ? name : `${folder}/${name}`;
        const directory = type === "Directory";
        if (PathFilter.excludes(ignored, entry, { directory })) return Effect.succeed([]);
        return directory ? keptIn(entry, ignored) : Effect.succeed([entry]);
      },
      { concurrency: 1 },
    );
    return kept.flat();
  });

  return Git.Git.of({
    files: keptIn("", PathFilter.empty).pipe(
      Effect.flatMap((listed) => GitFiles.present({ root, listed })),
      Effect.provideService(Path.Path, path),
      Effect.withSpan("TestGit.files"),
    ),
  });
});

/**
 * A `Git` for tests over the files on the `FileSystem` it is given, such as
 * `TestFileSystem`'s: those the `.gitignore` files there don't ignore, in any
 * folder, as git reads them.
 *
 * **Details**
 *
 * CliKit's `Root` is the top of the git repository, and no file in it is
 * tracked yet. So a file a `.gitignore` names is never listed, though git lists
 * one it tracks, and only `.gitignore` files count, not a person's own ignore
 * list or `.git/info/exclude`. A git repository inside the Repo is a defect.
 * And `?`, or a class such as `[!a]`, matches a letter that isn't ASCII, such as
 * `é`, which git reads as more than one character. Test what needs any of these,
 * or a folder that is no git repository, with git in a temporary folder.
 *
 * It reads the files each time it is asked, so it sees what a run has committed
 * when the Draft is over the same files, as in the example.
 *
 * **Example** (A Repo in memory that ignores its build output)
 *
 * ```ts
 * import * as Layer from "effect/Layer"
 * import * as Path from "effect/Path"
 * import * as CliKit from "@camocado/clikit/CliKit"
 * import * as Draft from "@camocado/clikit/Draft"
 * import * as TestFileSystem from "@camocado/clikit/testing/TestFileSystem"
 * import * as TestGit from "@camocado/clikit/testing/TestGit"
 *
 * const disk = TestFileSystem.layer({
 *   files: { "/repo/.gitignore": "dist/", "/repo/a.ts": "", "/repo/dist/a.js": "" }
 * })
 *
 * // Its files are .gitignore and a.ts.
 * const layer = Layer.merge(TestGit.layer, Layer.fresh(Draft.layerFileSystem)).pipe(
 *   Layer.provideMerge(Layer.mergeAll(disk, Path.layer, Layer.succeed(CliKit.Root, "/repo")))
 * )
 * ```
 *
 * @category layers
 * @since 1.0.0
 */
export const layer: Layer.Layer<Git.Git, never, CliKit.Root | FileSystem.FileSystem | Path.Path> =
  // Effect builds a constant layer once for all it is given to, so without `fresh`, a test
  // inside a block that has one would get the block's, over its files.
  Layer.effect(Git.Git, make).pipe(Layer.fresh);
