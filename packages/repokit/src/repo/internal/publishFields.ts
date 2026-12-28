/**
 * The fields a public Library's manifest carries: `exports` that lead to the
 * build in `dist/`, here and on npm alike, so nothing in `publishConfig` swaps
 * them, and repokit's defaults.
 */
import * as Record from "effect/Record";
import type * as Schema from "effect/Schema";
import * as PackageJson from "@camocado/clikit/repo/PackageJson";
import { isObject } from "./json.ts";

/**
 * The `exports` entry every package carries, which leads to its manifest: all a
 * CLI exports.
 *
 * @internal
 */
export const MANIFEST_EXPORT = {
  [PackageJson.manifestEntryPoint]: PackageJson.manifestEntryPoint,
};

/**
 * Where a module in `src/` lands in the build: `./src/x.ts` is `./dist/x.js`.
 * The manifest's own entry is no module, and `withDefaults` says where it leads.
 */
const toDist = (target: Schema.Json): Schema.Json => {
  if (typeof target === "string") {
    return target.replace(/^\.\/src\//, "./dist/").replace(/\.ts$/, ".js");
  }
  if (Array.isArray(target)) {
    return target.map(toDist);
  }
  if (isObject(target)) {
    return Record.map(target, (value, key) =>
      key === PackageJson.manifestEntryPoint ? value : toDist(value),
    );
  }
  return target;
};

/**
 * A manifest whose `exports` lead each module in `src/` to its build in
 * `dist/`. An entry already there, or blocked, stays as it is.
 *
 * @internal
 */
export const withExportsInDist = (json: Schema.JsonObject): Schema.JsonObject => {
  const exports = json["exports"];
  return exports === undefined ? json : { ...json, exports: toDist(exports) };
};

/** What these rules derive for every public package, whatever `publishConfig` has. */
const DERIVED = new Set(["bin", "exports", "imports"]);

/** What else pnpm swaps in from `publishConfig` when packing, but for `name`. */
const SWAPPED = new Set([
  "browser",
  "cpu",
  "engines",
  "es2015",
  "esnext",
  "libc",
  "main",
  "module",
  "os",
  "type",
  "types",
  "typesVersions",
  "typings",
  "umd:main",
  "unpkg",
]);

/**
 * A manifest whose `publishConfig` swaps nothing in when packing: what it would
 * have swapped in is the manifest's own, so it packs as it did, but for what the
 * rules derive. Its other keys stay where they are.
 *
 * @internal
 */
export const withoutPublishSwap = (json: Schema.JsonObject): Schema.JsonObject => {
  const { publishConfig } = json;
  if (!isObject(publishConfig)) return json;
  return {
    ...json,
    ...Record.filter(publishConfig, (_, key) => SWAPPED.has(key)),
    publishConfig: Record.filter(publishConfig, (_, key) => !SWAPPED.has(key) && !DERIVED.has(key)),
  };
};

/** `exports` as a map of subpaths: a path, a list or conditions alone are those of the package's root. */
const subpathsOf = (exports: Schema.Json | undefined): Schema.JsonObject => {
  if (exports === undefined || exports === null) return {};
  const isMap = isObject(exports) && Object.keys(exports).every((key) => key.startsWith("."));
  return isMap ? exports : { ".": exports };
};

/** `exports` that lead `./package.json` to the manifest, first when it is new. */
const withManifestExport = (exports: Schema.Json | undefined): Schema.JsonObject => {
  const map = subpathsOf(exports);
  return PackageJson.manifestEntryPoint in map
    ? { ...map, ...MANIFEST_EXPORT }
    : { ...MANIFEST_EXPORT, ...map };
};

const mergeFragment = (
  target: Schema.JsonObject,
  fragment: Schema.JsonObject,
  atRoot: boolean,
): Schema.JsonObject => {
  const merged: Record<string, Schema.Json> = { ...target };
  for (const [key, value] of Object.entries(fragment)) {
    const existing = target[key];
    if (atRoot && key === "files" && Array.isArray(value)) {
      const current = Array.isArray(existing) ? existing : [];
      merged[key] = [...current, ...value.filter((entry) => !current.includes(entry))];
    } else if (isObject(value) && isObject(existing)) {
      merged[key] = mergeFragment(existing, value, false);
    } else {
      merged[key] = value;
    }
  }
  return merged;
};

/**
 * A manifest merged with `fragment`, repokit's defaults for a public Library,
 * whose `exports` lead `./package.json` to the manifest. `files` gains the
 * fragment's entries and keeps its own; keys already there keep their place,
 * so a manifest already in sync comes back unchanged.
 *
 * @internal
 */
export const withDefaults = ({
  json,
  fragment,
}: {
  readonly json: Schema.JsonObject;
  readonly fragment: Schema.JsonObject;
}): Schema.JsonObject => {
  const merged = mergeFragment(json, fragment, true);
  return { ...merged, exports: withManifestExport(merged["exports"]) };
};
