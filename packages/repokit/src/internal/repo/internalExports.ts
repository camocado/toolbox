/**
 * The `exports` entry that keeps a package's internal modules its own. `./*`
 * gives other packages every module in `src/`, `src/internal/` included, unless
 * `./internal/*` is blocked beside it.
 */
import type * as Schema from "effect/Schema";
import { isObject } from "./json.ts";

const MODULES = "./*";
const INTERNAL_MODULES = "./internal/*";

/**
 * A manifest whose `exports` block `./internal/*` when they have `./*`, right
 * after it when the block is new, with every other key where it was. One whose
 * `exports` name each module opens no internal one, and is left alone.
 *
 * @internal
 */
export const withInternalsBlocked = (json: Schema.JsonObject): Schema.JsonObject => {
  const exports = json["exports"];
  if (!isObject(exports) || !(MODULES in exports) || exports[INTERNAL_MODULES] === null) {
    return json;
  }
  return {
    ...json,
    exports: Object.fromEntries(
      Object.entries(exports).flatMap(([key, value]): ReadonlyArray<[string, Schema.Json]> => {
        if (key === INTERNAL_MODULES) return [];
        return key === MODULES
          ? [
              [key, value],
              [INTERNAL_MODULES, null],
            ]
          : [[key, value]];
      }),
    ),
  };
};
