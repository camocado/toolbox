/**
 * What a public CLI carries to build as one bundle and run it: the fields of
 * its manifest, CliKit among its devDependencies, whose Pack options its Vite
 * config builds with, and a stub for each bin, which rk writes from its build
 * templates.
 *
 * The bundle holds every dependency, so a CLI lists none at run time, and
 * points at what it runs here as on npm, with no `publishConfig` swap.
 */
import type { Schema } from "effect";
import * as Fragments from "./fragments.ts";
import { isObject } from "./json.ts";
import * as PublishFields from "./publish-fields.ts";

/**
 * The build template of a bin's stub.
 *
 * @internal
 */
export const STUB_TEMPLATE = "bin.mjs";

/**
 * The stub the bin `name` runs, from the package's folder, with `/`.
 *
 * @internal
 */
export const stubOf = (name: string) => `bin/${name}.mjs`;

/**
 * A manifest whose `bin` runs the stub of each of `names`.
 *
 * @internal
 */
export const withStubBins =
  (names: ReadonlyArray<string>) =>
  (json: Schema.JsonObject): Schema.JsonObject => ({
    ...json,
    bin: Object.fromEntries(names.map((name) => [name, `./${stubOf(name)}`])),
  });

/** The `exports` of a CLI: nothing to import but its manifest. */
const MANIFEST_ONLY = { "./package.json": "./package.json" };

/**
 * A manifest whose `exports` hold `./package.json` alone.
 *
 * @internal
 */
export const withManifestExportOnly = (json: Schema.JsonObject): Schema.JsonObject => ({
  ...json,
  exports: MANIFEST_ONLY,
});

/**
 * A manifest with its `dependencies` moved to `devDependencies`, sorted by
 * name: one listed in both keeps its devDependencies specifier.
 *
 * @internal
 */
export const withoutRuntimeDependencies = (json: Schema.JsonObject): Schema.JsonObject => {
  const runtime = json["dependencies"];
  if (runtime === undefined) return json;
  const dev = json["devDependencies"];
  const devDependencies = Object.fromEntries(
    Object.entries({ ...(isObject(runtime) ? runtime : {}), ...(isObject(dev) ? dev : {}) }).sort(
      ([a], [b]) => a.localeCompare(b),
    ),
  );
  // In the place of `dependencies` when the manifest had no devDependencies.
  return Object.fromEntries(
    Object.entries(json).flatMap(([key, value]): ReadonlyArray<[string, Schema.Json]> => {
      if (key === "dependencies")
        return dev === undefined ? [["devDependencies", devDependencies]] : [];
      return key === "devDependencies" ? [[key, devDependencies]] : [[key, value]];
    }),
  );
};

/**
 * The package a CLI's Vite config takes its Pack options from.
 *
 * @internal
 */
export const CLIKIT = "@camocado/clikit";

/**
 * Whether a manifest lists CliKit as a dependency or a devDependency; the
 * rules move one from the first to the second.
 *
 * @internal
 */
export const listsClikit = (json: Schema.JsonObject): boolean =>
  (["dependencies", "devDependencies"] as const).some((field) => {
    const listed = json[field];
    return isObject(listed) && CLIKIT in listed;
  });

/**
 * A manifest whose devDependencies list CliKit, at `specifier` when they
 * didn't, sorted by name. One already listed keeps its specifier.
 *
 * @internal
 */
export const withClikit =
  (specifier: string) =>
  (json: Schema.JsonObject): Schema.JsonObject => {
    const dev = json["devDependencies"];
    const current = isObject(dev) ? dev : {};
    if (CLIKIT in current) return json;
    const devDependencies = Object.fromEntries(
      Object.entries({ ...current, [CLIKIT]: specifier }).sort(([a], [b]) => a.localeCompare(b)),
    );
    return { ...json, devDependencies };
  };

/**
 * A manifest whose build scripts run Vite+ Pack.
 *
 * @internal
 */
export const withBuildScript = (json: Schema.JsonObject): Schema.JsonObject => {
  const scripts = json["scripts"];
  return {
    ...json,
    scripts: { ...(isObject(scripts) ? scripts : {}), ...Fragments.cliManifest.scripts },
  };
};

/**
 * A manifest whose `files` hold the stub of each of `names`, the bundle, its
 * map, `src/` and its third-party notices, without a Library's build. Entries of its own stay.
 *
 * @internal
 */
export const withFiles =
  (names: ReadonlyArray<string>) =>
  (json: Schema.JsonObject): Schema.JsonObject => {
    const wanted: ReadonlyArray<string> = [...names.map(stubOf), ...Fragments.cliManifest.files];
    const current = json["files"];
    const kept = (Array.isArray(current) ? current : []).filter(
      (entry) =>
        typeof entry !== "string" ||
        !Fragments.libraryFiles.includes(entry) ||
        wanted.includes(entry),
    );
    return { ...json, files: [...kept, ...wanted.filter((entry) => !kept.includes(entry))] };
  };

/**
 * A manifest whose `publishConfig` swaps nothing in, with repokit's defaults
 * for it and `engines`. Keys already there keep their place.
 *
 * @internal
 */
export const withCliPublishConfig = (json: Schema.JsonObject): Schema.JsonObject => {
  const { publishConfig, engines } = PublishFields.withoutPublishSwap(json);
  return {
    ...json,
    publishConfig: {
      ...(isObject(publishConfig) ? publishConfig : {}),
      ...Fragments.cliManifest.publishConfig,
    },
    engines: { ...(isObject(engines) ? engines : {}), ...Fragments.cliManifest.engines },
  };
};
