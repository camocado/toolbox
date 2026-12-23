/**
 * A Draft whose files are held in memory, for testing code that changes files
 * through the Draft without a disk.
 *
 * @since 1.0.0
 */
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Draft from "../Draft.ts";
import * as TestFileSystem from "./TestFileSystem.ts";

/**
 * A Draft over files held in memory, for tests: `files` maps each absolute
 * path to its text, and the directories holding them are there too.
 *
 * **Details**
 *
 * It is `Draft.layerFileSystem` over `TestFileSystem`, so a commit applies the
 * changes to those files as it would on a disk, and later reads see them. A
 * directory stays when what it held is removed.
 *
 * Paths are those of the `Path` the test is given, such as Windows', and POSIX
 * ones when it is given none.
 *
 * It gives only the Draft. For code that reads the disk directly too, provide
 * `TestFileSystem` with `Draft.layerFileSystem` on it, and both see the same
 * files: `TestFileSystem.layer` has the example.
 *
 * **Example** (A test's Draft)
 *
 * ```ts
 * import * as TestDraft from "@camocado/clikit/testing/TestDraft"
 *
 * const layer = TestDraft.layer({ files: { "/repo/README.md": "# Repo" } })
 * ```
 *
 * @category layers
 * @since 1.0.0
 */
export const layer = (options: {
  /** Each absolute path, mapped to the file's text. */
  readonly files: Readonly<Record<string, string>>;
}): Layer.Layer<Draft.Draft> =>
  Effect.serviceOption(Path.Path).pipe(
    Effect.map(Option.match({ onNone: () => Path.layer, onSome: Layer.succeed(Path.Path) })),
    Effect.map((paths) =>
      // Effect builds a layer once for all it is given to, so without `fresh`, a Draft
      // given inside a block that has another would be that one, over its files.
      Layer.fresh(Draft.layerFileSystem).pipe(
        Layer.provide([TestFileSystem.layer(options), paths]),
      ),
    ),
    Layer.unwrap,
  );
