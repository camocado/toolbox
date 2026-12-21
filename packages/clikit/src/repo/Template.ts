/**
 * Reading a folder of files the CLI provides, for it to write into the Repo
 * with whatever it changes in them, such as a name.
 *
 * @since 1.0.0
 */
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import type * as PlatformError from "effect/PlatformError";

/**
 * Each file's text in `dir`, an absolute path, by its path from there, with `/`
 * between segments: a folder's own files, then each folder in it, by name. A
 * folder named in `skip`, such as `node_modules`, is left out wherever it is,
 * and never read.
 *
 * **Example** (Writing a template under a new name)
 *
 * ```ts
 * import * as Effect from "effect/Effect"
 * import * as Draft from "@camocado/clikit/Draft"
 * import * as Template from "@camocado/clikit/repo/Template"
 *
 * const add = Effect.gen(function* () {
 *   const draft = yield* Draft.Draft
 *   const files = yield* Template.read({ dir: "/cli/templates/lib", skip: ["node_modules"] })
 *   for (const [file, text] of files) {
 *     yield* draft.writeFileString(
 *       `/repo/packages/widget/${file}`,
 *       text.replaceAll("@template/lib", "@repo/widget")
 *     )
 *   }
 * })
 * ```
 *
 * @category constructors
 * @since 1.0.0
 */
export const read = Effect.fn("Template.read")(function* (options: {
  readonly dir: string;
  readonly skip?: ReadonlyArray<string>;
}) {
  const { dir, skip = [] } = options;
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const files = new Map<string, string>();
  const readInto = (at: string): Effect.Effect<void, PlatformError.PlatformError> =>
    Effect.gen(function* () {
      const folders: Array<string> = [];
      for (const entry of (yield* fs.readDirectory(path.join(dir, at))).toSorted()) {
        const inside = at === "" ? entry : `${at}/${entry}`;
        const full = path.join(dir, inside);
        if ((yield* fs.stat(full)).type !== "Directory") {
          const text = yield* fs.readFileString(full);
          files.set(inside, text);
        } else if (!skip.includes(entry)) {
          folders.push(inside);
        }
      }
      yield* Effect.forEach(folders, readInto, { concurrency: 1, discard: true });
    });
  yield* readInto("");
  const read: ReadonlyMap<string, string> = files;
  return read;
});
