/**
 * The `imports` entry every package carries, so its own tests reach any module
 * in `src/`, internal ones included, as `#src/<path>`. A package's `imports`
 * apply only to its own files, so the `exports` map still decides what other
 * packages reach; public packages publish the field empty.
 */
import type * as Schema from "effect/Schema";
import type * as PackageJson from "@camocado/clikit/repo/PackageJson";
import { isObject } from "./json.ts";

/** @internal */
export const SOURCE_PATTERN = "#src/*";

/** @internal */
export const SOURCE_TARGET = "./src/*.ts";

/**
 * Whether a manifest has a `#src/*` import, whatever it leads to.
 *
 * @internal
 */
export const hasSourceImports = ({ imports }: PackageJson.PackageJson) =>
  SOURCE_PATTERN in (imports ?? {});

/**
 * A manifest with `#src/*` in its `imports`, keeping every other key where it
 * was. `imports` is right after `exports` when it is new, or last without them.
 *
 * @internal
 */
export const withSourceImports = (json: Schema.JsonObject): Schema.JsonObject => {
  const current = json["imports"];
  if (isObject(current) && current[SOURCE_PATTERN] === SOURCE_TARGET) {
    return json;
  }
  const imports = { ...(isObject(current) ? current : {}), [SOURCE_PATTERN]: SOURCE_TARGET };
  if ("imports" in json || !("exports" in json)) {
    return { ...json, imports };
  }
  return Object.fromEntries(
    Object.entries(json).flatMap(([key, value]) =>
      key === "exports"
        ? [
            [key, value],
            ["imports", imports],
          ]
        : [[key, value]],
    ),
  );
};
