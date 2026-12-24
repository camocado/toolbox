/**
 * A Draft whose files are held in memory, for testing code that changes files
 * through the Draft without a disk.
 *
 * @since 1.0.0
 */
import * as Layer from "effect/Layer";
import type * as Path from "effect/Path";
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
 * Its paths are those of the `Path` it is given: the platform's, when the test
 * has its platform around it, or those of Effect's `Path.layer`, which are POSIX.
 *
 * It gives only the Draft. For code that reads the disk directly too, provide
 * `TestFileSystem` with the Draft's disk layer on it, and both see the same files:
 * `TestFileSystem.layer` has the example.
 *
 * **Example** (A test's Draft)
 *
 * ```ts
 * import * as Layer from "effect/Layer"
 * import * as Path from "effect/Path"
 * import * as TestDraft from "@camocado/clikit/testing/TestDraft"
 *
 * const layer = TestDraft.layer({ files: { "/repo/README.md": "# Repo" } }).pipe(
 *   Layer.provide(Path.layer)
 * )
 * ```
 *
 * @category layers
 * @since 1.0.0
 */
export const layer = (options: {
  /** Each absolute path, mapped to the file's text. */
  readonly files: Readonly<Record<string, string>>;
}): Layer.Layer<Draft.Draft, never, Path.Path> =>
  // Effect builds a layer once for all it is given to, so without `fresh`, a Draft
  // given inside a block that has another would be that one, over its files.
  Layer.fresh(Draft.layerFileSystem.pipe(Layer.provide(TestFileSystem.layer(options))));
