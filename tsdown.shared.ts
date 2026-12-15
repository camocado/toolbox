/**
 * How each Public package builds, by its kind. rk writes and keeps this file:
 * `rk pkg check` reports a change to it, and `rk pkg check --fix` writes it back.
 * Each package's own `tsdown.config.ts` calls `build` with its kind.
 */
import * as Fs from "node:fs";
import * as Path from "node:path";
import * as Tsdown from "tsdown";

/** What a package is: a CLI is only run, never imported, and a Library is only imported. */
export type Kind = "cli" | "library";

/** The names a manifest lists in `fields`. */
const namesIn = (manifest: Record<string, unknown>, fields: ReadonlyArray<string>) =>
  fields.flatMap((field) => {
    const listed = manifest[field];
    return typeof listed === "object" && listed !== null ? Object.keys(listed) : [];
  });

/** The `package.json` in `dir`, which is an object or no manifest at all. */
const readManifest = (dir: string): Record<string, unknown> => {
  const file = Path.join(dir, "package.json");
  const parsed: unknown = JSON.parse(Fs.readFileSync(file, "utf8"));
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new Error(`${file} isn't a JSON object`);
  }
  return { ...parsed };
};

/** The folder of the package `name` as Node resolves it from `from`; none when it isn't installed. */
const installed = (name: string, from: string): string | undefined => {
  for (let dir = from; ; dir = Path.dirname(dir)) {
    const candidate = Path.join(dir, "node_modules", name);
    if (Fs.existsSync(Path.join(candidate, "package.json"))) return Fs.realpathSync(candidate);
    if (Path.dirname(dir) === dir) return undefined;
  }
};

/**
 * The names of what a CLI in `dir` may bundle: its devDependencies, and every
 * package they depend on. Anything else the bundle would hold fails the build.
 */
const bundleable = (dir: string): ReadonlyArray<string> => {
  const allowed = new Set<string>();
  const visit = (from: string, names: ReadonlyArray<string>) => {
    for (const name of names) {
      if (allowed.has(name)) continue;
      allowed.add(name);
      const found = installed(name, from);
      if (found !== undefined) {
        visit(found, namesIn(readManifest(found), DEPENDENCY_FIELDS));
      }
    }
  };
  visit(dir, namesIn(readManifest(dir), ["devDependencies"]));
  return [...allowed];
};

/** One pattern matching exactly `names`, so tsdown never lists those a bundle leaves out. */
const exactly = (names: ReadonlyArray<string>) =>
  new RegExp(`^(?:${names.map(RegExp.escape).join("|")})$`);

/** The fields whose packages a bundled package needs installed beside it. */
const DEPENDENCY_FIELDS = ["dependencies", "optionalDependencies", "peerDependencies"];

/**
 * The build of the package in the working directory, which the build script
 * runs tsdown in.
 *
 * A CLI is one bundle, `dist/bin.mjs`, from `src/bin.ts`, holding every
 * dependency, with a source map that carries its sources. It imports nothing
 * but Node's own modules, so it installs with no dependencies.
 *
 * A Library is one JavaScript file in `dist/` for each module in `src/`, each
 * with a source map to the `src/` it ships beside, and every dependency left
 * for its consumers to install. Its declarations are the Repo's compiler's,
 * which its build script runs after tsdown, into the same folder.
 *
 * A build first empties `dist/` of the last one. A watch never deletes: tsdown
 * would delete each file before rewriting it, and a CLI's watch, bundling a
 * Library's build, fails on a module it finds missing in that moment.
 */
export const build =
  (kind: Kind): Tsdown.UserConfigFn =>
  // tsdown's own options: `watch` is whether, or what, `--watch` watches.
  ({ watch: watching }) => {
    const dir = process.cwd();
    const clean = watching === undefined || watching === false;
    switch (kind) {
      case "cli":
        return Tsdown.defineConfig({
          entry: { bin: "src/bin.ts" },
          outDir: "dist",
          format: "esm",
          platform: "node",
          fixedExtension: true,
          sourcemap: true,
          // License comments stay with the code they cover; the source map keeps the rest.
          outputOptions: { comments: { legal: true, annotation: false, jsdoc: false } },
          dts: false,
          clean,
          deps: { onlyBundle: exactly(bundleable(dir)), onlyImport: [] },
        });
      case "library":
        return Tsdown.defineConfig({
          entry: "src/**/*.ts",
          unbundle: true,
          root: "src",
          outDir: "dist",
          format: "esm",
          platform: "node",
          // `.js`, as the package's `exports` name it: the package is `"type": "module"`.
          fixedExtension: false,
          sourcemap: true,
          dts: false,
          clean,
          deps: { neverBundle: true },
        });
      default: {
        const _exhaustive: never = kind;
        return _exhaustive;
      }
    }
  };
