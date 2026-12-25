/**
 * What a public CLI carries to build as one bundle and run it: the fields of
 * its manifest, CliKit among its devDependencies, whose Pack options its Vite
 * config builds with, and the stub its bins run, which rk writes from its build
 * templates.
 *
 * The bundle holds every dependency, so a CLI lists none at run time, and
 * points at what it runs here as on npm, with no `publishConfig` swap.
 */
import * as Record from "effect/Record";
import type * as Schema from "effect/Schema";
import * as PackageJson from "@camocado/clikit/repo/PackageJson";
import repokitManifest from "../../../package.json" with { type: "json" };
import type * as Members from "../Members.ts";
import * as Fragments from "./fragments.ts";
import { isObject } from "./json.ts";
import * as PublishFields from "./publishFields.ts";
import { specifierFor } from "./repoDependencies.ts";

/**
 * The build template of the stub.
 *
 * @internal
 */
export const STUB_TEMPLATE = "bin.mjs";

/**
 * The entry of a CLI, from the package's folder, with `/`: what a private one's
 * bin runs, and a public one is bundled from.
 *
 * @internal
 */
export const ENTRY = "src/bin.ts";

/**
 * The stub every bin of a CLI runs, since each runs the one bundle, from the
 * package's folder, with `/`.
 *
 * @internal
 */
export const STUB = "bin/bin.mjs";

/**
 * A manifest whose `bin` runs the stub: each command of a map, or the lone file
 * npm names for the package, which a map with no command in it becomes.
 *
 * @internal
 */
export const withStubBins = (json: Schema.JsonObject): Schema.JsonObject => {
  const { bin } = json;
  const stub = `./${STUB}`;
  return {
    ...json,
    bin: isObject(bin) && Object.keys(bin).length > 0 ? Record.map(bin, () => stub) : stub,
  };
};

/**
 * The `exports` of a CLI: nothing to import but its manifest.
 *
 * @internal
 */
export const MANIFEST_ONLY = { "./package.json": "./package.json" };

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
 * name: one listed in both keeps its `dependencies` specifier, the one pnpm
 * installs.
 *
 * @internal
 */
export const withoutRuntimeDependencies = (json: Schema.JsonObject): Schema.JsonObject => {
  const runtime = json["dependencies"];
  if (!isObject(runtime) || Object.keys(runtime).length === 0) return json;
  const dev = json["devDependencies"];
  const devDependencies = Object.fromEntries(
    Object.entries({ ...(isObject(dev) ? dev : {}), ...runtime }).sort(([a], [b]) =>
      a.localeCompare(b),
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
 * The specifier a CLI lists CliKit at: the Repo's own CliKit when it is a
 * package of the Repo, else rk's version, which every Public package shares
 * (ADR-0003), so the CliKit rk is built on.
 *
 * @internal
 */
export const clikitSpecifier = (members: ReadonlyArray<Members.Member>) =>
  members.some((member) => member.manifest.name === CLIKIT)
    ? specifierFor("devDependencies")
    : `^${repokitManifest.version}`;

/**
 * Whether a manifest's devDependencies list CliKit, where a CLI lists what its
 * bundle holds.
 *
 * @internal
 */
export const listsClikit = (json: Schema.JsonObject): boolean => {
  const dev = json["devDependencies"];
  return isObject(dev) && CLIKIT in dev;
};

/**
 * A manifest whose devDependencies list CliKit, at `specifier` when they
 * didn't. One already listed keeps its specifier.
 *
 * @internal
 */
export const withClikit =
  (specifier: string) =>
  (json: Schema.JsonObject): Schema.JsonObject =>
    listsClikit(json)
      ? json
      : PackageJson.withDependency({ field: "devDependencies", name: CLIKIT, specifier })(json);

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
 * A manifest whose `files` hold the stub, the bundle, its map, `src/` and its
 * third-party notices, without a Library's build. Entries of its own stay.
 *
 * @internal
 */
export const withFiles = (json: Schema.JsonObject): Schema.JsonObject => {
  const wanted: ReadonlyArray<string> = Fragments.cliManifest.files;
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
