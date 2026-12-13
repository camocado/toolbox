/**
 * Copying a folder the CLI provides into the Repo, changing text on the way.
 * What changes, such as a name, is the CLI's to say.
 *
 * @since 1.0.0
 */
import { Effect, FileSystem, Path, type PlatformError } from "effect";
import * as Draft from "@camocado/clikit/Draft";

/**
 * A template, read and ready to copy.
 *
 * @category models
 * @since 1.0.0
 */
export interface Template {
  /** Its folder, absolute. */
  readonly dir: string;
  /** Each file's text, by its path inside the template, with `/` between segments. */
  readonly files: ReadonlyMap<string, string>;
  /** The folders inside it that a copy leaves out, written as `files` writes its paths. */
  readonly skipped: ReadonlyArray<string>;
}

/**
 * Reads the template in `dir`, an absolute path. A folder named in `skip`,
 * such as `node_modules`, is left out wherever it is, and never read.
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
  const skipped: Array<string> = [];
  /** A folder's own files, then each folder in it, by name: the order a copy holds them in. */
  const readInto = (at: string): Effect.Effect<void, PlatformError.PlatformError> =>
    Effect.gen(function* () {
      const folders: Array<string> = [];
      for (const entry of (yield* fs.readDirectory(path.join(dir, at))).toSorted()) {
        const inside = at === "" ? entry : `${at}/${entry}`;
        const full = path.join(dir, inside);
        if ((yield* fs.stat(full)).type !== "Directory") {
          files.set(inside, yield* fs.readFileString(full));
        } else if (skip.includes(entry)) {
          skipped.push(inside);
        } else {
          folders.push(inside);
        }
      }
      yield* Effect.forEach(folders, readInto, { discard: true });
    });
  yield* readInto("");
  return { dir, files, skipped } satisfies Template;
});

/**
 * One file of a template, as `copy` offers it to be changed.
 *
 * @category models
 * @since 1.0.0
 */
export interface File {
  /** Its path inside the template, with `/` between segments. */
  readonly path: string;
  /** Its text. */
  readonly text: string;
}

/**
 * Holds a copy of `template` at `to`, an absolute path, in the Draft. Each
 * file's text is what `transform` returns for it, or as it was without one.
 *
 * **Details**
 *
 * A file `transform` returns unchanged is copied as it is, bytes and all, so a
 * template can hold files that aren't text. Into a folder that is already there,
 * the template's files replace those of the same name, and nothing else changes.
 *
 * **Example** (Naming the copy)
 *
 * ```ts
 * import { Effect } from "effect"
 * import * as Template from "@camocado/clikit-repo/Template"
 *
 * const add = Effect.gen(function* () {
 *   const template = yield* Template.read({ dir: "/cli/templates/lib", skip: ["node_modules"] })
 *   yield* Template.copy({
 *     template,
 *     to: "/repo/packages/widget",
 *     transform: ({ text }) => text.replaceAll("@template/lib", "@repo/widget")
 *   })
 * })
 * ```
 *
 * @category combinators
 * @since 1.0.0
 */
export const copy = Effect.fn("Template.copy")(function* (options: {
  readonly template: Template;
  readonly to: string;
  readonly transform?: (file: File) => string;
}) {
  const { template, to, transform } = options;
  const draft = yield* Draft.Draft;
  const path = yield* Path.Path;
  if (yield* draft.exists(to)) {
    // File by file, so nothing already there is taken for part of the copy.
    yield* Effect.forEach(
      template.files.keys(),
      (file) => draft.copy(path.join(template.dir, file), path.join(to, file)),
      { discard: true },
    );
  } else {
    yield* draft.copy(template.dir, to);
    yield* Effect.forEach(template.skipped, (dir) => draft.remove(path.join(to, dir)), {
      discard: true,
    });
  }
  for (const [file, text] of template.files) {
    const next = transform?.({ path: file, text }) ?? text;
    if (next !== text) {
      yield* draft.writeFileString(path.join(to, file), next);
    }
  }
});
