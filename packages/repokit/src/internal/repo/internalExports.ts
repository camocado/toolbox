/**
 * The `exports` entries that keep a package's internal modules its own. `./*`
 * gives other packages every module in `src/`, those in an `internal/` folder
 * included, unless each folder is blocked beside it: the root's as
 * `./internal/*`, and a source folder's as `./<folder>/internal/*`.
 */
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import type * as PlatformError from "effect/PlatformError";
import type * as Schema from "effect/Schema";
import * as Draft from "@camocado/clikit/Draft";
import { isObject } from "./json.ts";

const MODULES = "./*";
const INTERNAL = "internal";
const INTERNAL_MODULES = `./${INTERNAL}/*`;

/**
 * The entry that blocks each source folder's `internal/` in `dir`, absolute,
 * whose own modules are exported under `prefix`. One inside another needs no
 * entry, as the outer one's covers it.
 */
const blocksIn = (options: {
  readonly dir: string;
  readonly prefix: string;
}): Effect.Effect<ReadonlyArray<string>, PlatformError.PlatformError, Draft.Draft | Path.Path> =>
  Effect.gen(function* () {
    const { dir, prefix } = options;
    const draft = yield* Draft.Draft;
    const path = yield* Path.Path;
    const names = (yield* draft.readDirectory(dir)).filter((name) => name !== INTERNAL);
    const blocks = yield* Effect.forEach(
      names,
      Effect.fnUntraced(function* (name) {
        const folder = path.join(dir, name);
        // Only a folder can be read as one: a module is no source folder.
        const inside = yield* Effect.option(draft.readDirectory(folder));
        if (Option.isNone(inside)) return [];
        const deeper = yield* blocksIn({ dir: folder, prefix: `${prefix}${name}/` });
        return inside.value.includes(INTERNAL)
          ? [`${prefix}${name}/${INTERNAL}/*`, ...deeper]
          : deeper;
      }),
      { concurrency: 1 },
    );
    return blocks.flat();
  });

/**
 * The `exports` entry that blocks each source folder's `internal/` in the
 * package at `dir`, absolute, as this run has left it. None without a `src/`
 * folder.
 *
 * @internal
 */
export const sourceFolderBlocks = Effect.fnUntraced(function* (dir: string) {
  const draft = yield* Draft.Draft;
  const path = yield* Path.Path;
  const src = path.join(dir, "src");
  return (yield* draft.exists(src)) ? yield* blocksIn({ dir: src, prefix: "./" }) : [];
});

/**
 * A manifest whose `exports`, when they have `./*`, block `./internal/*` and
 * each of `blocks`, as `sourceFolderBlocks` gives them. A new block is right
 * after the root's, or after `./*` when that is new too, with every other key
 * where it was. One whose `exports` name each module opens no internal one, and
 * is left alone.
 *
 * @internal
 */
export const withInternalsBlocked = (options: {
  readonly json: Schema.JsonObject;
  readonly blocks: ReadonlyArray<string>;
}): Schema.JsonObject => {
  const { json, blocks } = options;
  const exports = json["exports"];
  if (!isObject(exports) || !(MODULES in exports)) return json;
  const open = [INTERNAL_MODULES, ...blocks].filter((key) => exports[key] !== null);
  if (open.length === 0) return json;
  const anchor = open.includes(INTERNAL_MODULES) ? MODULES : INTERNAL_MODULES;
  return {
    ...json,
    exports: Object.fromEntries(
      Object.entries(exports)
        .filter(([key]) => !open.includes(key))
        .flatMap(([key, value]): ReadonlyArray<[string, Schema.Json]> => [
          [key, value],
          ...(key === anchor ? open.map((block): [string, null] => [block, null]) : []),
        ]),
    ),
  };
};
