/**
 * What a public CLI carries to build as one bundle and run it: the fields of
 * its manifest, a stub for each bin, its own tsdown config, and the Repo's
 * shared one, the files rk writes from its build templates.
 *
 * The bundle holds every dependency, so a CLI lists none at run time, and
 * points at what it runs here as on npm, with no `publishConfig` swap.
 */
import type { Schema } from "effect";
import * as Fragments from "./fragments.ts";
import { isObject } from "./json.ts";

/**
 * The folder in repokit's templates that its build templates are in.
 *
 * @internal
 */
export const TEMPLATES = "build";

/**
 * The build template of a bin's stub.
 *
 * @internal
 */
export const STUB_TEMPLATE = "bin.mjs";

/**
 * A package's own tsdown config, and its build template.
 *
 * @internal
 */
export const PACKAGE_CONFIG = "tsdown.config.ts";

/**
 * The Repo's shared tsdown config, at its root, and its build template.
 *
 * @internal
 */
export const SHARED_CONFIG = "tsdown.shared.ts";

/**
 * How the template of a package's tsdown config imports the shared one: from
 * where it sits in this Repo, `packages/repokit/templates/build`, so the
 * template type-checks in place. Its copy is repointed for its own depth.
 */
const TEMPLATE_SHARED_IMPORT = `"../../../../${SHARED_CONFIG}"`;

/**
 * The stub the bin `name` runs, from the package's folder, with `/`.
 *
 * @internal
 */
export const stubOf = (name: string) => `bin/${name}.mjs`;

/**
 * The text of a package's tsdown config, importing the shared one by
 * `sharedImport`: the path from the package to it, with `/`.
 *
 * @internal
 */
export const packageConfigText = (options: {
  readonly template: string;
  readonly sharedImport: string;
}) => options.template.replace(TEMPLATE_SHARED_IMPORT, JSON.stringify(options.sharedImport));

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
 * A manifest whose build script runs tsdown.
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
 * map and `src/`, without a Library's build. Entries of its own stay.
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

/** What a Library's `publishConfig` swaps in when packing, which a CLI runs as it is. */
const SWAPPED = new Set(["bin", "exports", "imports"]);

/**
 * A manifest whose `publishConfig` swaps nothing in, with repokit's defaults
 * for it and `engines`. Keys already there keep their place.
 *
 * @internal
 */
export const withoutPublishSwap = (json: Schema.JsonObject): Schema.JsonObject => {
  const { publishConfig, engines } = json;
  return {
    ...json,
    publishConfig: {
      ...Object.fromEntries(
        Object.entries(isObject(publishConfig) ? publishConfig : {}).filter(
          ([key]) => !SWAPPED.has(key),
        ),
      ),
      ...Fragments.cliManifest.publishConfig,
    },
    engines: { ...(isObject(engines) ? engines : {}), ...Fragments.cliManifest.engines },
  };
};
