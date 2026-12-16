// rk writes and keeps this file. Put local settings in the imported settings file when present.
import * as Fs from "node:fs";
import * as Path from "node:path";
import type { PackUserConfig } from "vite-plus/pack";

type DependencyField =
  | "dependencies"
  | "optionalDependencies"
  | "peerDependencies"
  | "devDependencies";
const dependencyFields = [
  "dependencies",
  "optionalDependencies",
  "peerDependencies",
] satisfies ReadonlyArray<DependencyField>;

/** Reads the dependency names the bundle can reach from a package manifest. */
const dependencyNames = (dir: string, fields: ReadonlyArray<DependencyField>) => {
  const file = Path.join(dir, "package.json");
  const manifest: unknown = JSON.parse(Fs.readFileSync(file, "utf8"));
  if (typeof manifest !== "object" || manifest === null || Array.isArray(manifest)) {
    throw new Error(`${file} isn't a JSON object`);
  }
  return fields.flatMap((field) => {
    if (!Object.hasOwn(manifest, field)) return [];
    const dependencies: unknown = Reflect.get(manifest, field);
    if (
      typeof dependencies !== "object" ||
      dependencies === null ||
      Array.isArray(dependencies) ||
      Object.values(dependencies).some((version: unknown) => typeof version !== "string")
    ) {
      throw new Error(`${file} has an invalid ${field} field`);
    }
    return Object.keys(dependencies);
  });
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
        visit(found, dependencyNames(found, dependencyFields));
      }
    }
  };
  visit(dir, dependencyNames(dir, ["devDependencies"]));
  return [...allowed];
};

/** One pattern for the allowlist so individual unused dependencies stay quiet. */
const onlyBundle = (names: ReadonlyArray<string>) =>
  names.length === 0 ? [] : [new RegExp(`^(?:${names.map(RegExp.escape).join("|")})$`)];

const config = {
  // Only inspect dependencies when Vite+ loads the Pack block.
  get pack() {
    return {
      entry: { bin: "src/bin.ts" },
      outDir: "dist",
      format: "esm",
      platform: "node",
      fixedExtension: true,
      sourcemap: true,
      // License comments stay with the code they cover.
      outputOptions: { comments: { legal: true, annotation: false, jsdoc: false } },
      dts: false,
      deps: { onlyBundle: onlyBundle(bundleable(process.cwd())), onlyImport: [] },
    } satisfies PackUserConfig;
  },
};

export default config;
