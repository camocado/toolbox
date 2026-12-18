// rk writes and keeps this file. Configure Vite in vite.config.ts.
import * as Fs from "node:fs";
import * as Path from "node:path";
import type { PackUserConfig, TsdownPlugin } from "vite-plus/pack";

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

/** A package the bundle holds code of, as its manifest and license files give it. */
interface BundledPackage {
  readonly name: string;
  readonly version: string | undefined;
  readonly license: string | undefined;
  readonly licenseTexts: ReadonlyArray<string>;
}

/** The name and version a package is listed under. */
const idOf = (bundled: BundledPackage) => `${bundled.name}@${bundled.version ?? "unversioned"}`;

/** The files beside a manifest that carry a package's license and its notices. */
const LICENSE_FILE = /^(?:licen[cs]e|copying|notice)(?:[.\-_]|$)/i;

/**
 * Finds the package a folder is in: the nearest manifest with a name at or
 * above it. None for the CLI in `self`, whose own code is no dependency of it,
 * or for a folder in no package.
 */
const packageFinder = (self: string) => {
  const cache = new Map<string, BundledPackage | undefined>();
  const packageAt = (dir: string): BundledPackage | undefined => {
    if (cache.has(dir)) return cache.get(dir);
    const file = Path.join(dir, "package.json");
    const manifest: unknown = Fs.existsSync(file)
      ? JSON.parse(Fs.readFileSync(file, "utf8"))
      : undefined;
    if (
      manifest !== undefined &&
      (typeof manifest !== "object" || manifest === null || Array.isArray(manifest))
    ) {
      throw new Error(`${file} isn't a JSON object`);
    }
    const field = (key: string) => {
      const value: unknown = manifest === undefined ? undefined : Reflect.get(manifest, key);
      return typeof value === "string" ? value : undefined;
    };
    const name = field("name");
    const parent = Path.dirname(dir);
    const bundled =
      name !== undefined
        ? {
            name,
            version: field("version"),
            license: field("license"),
            licenseTexts: Fs.readdirSync(dir)
              .filter((entry) => LICENSE_FILE.test(entry))
              .sort()
              .map((entry) => Fs.readFileSync(Path.join(dir, entry), "utf8").trim()),
          }
        : parent === dir
          ? undefined
          : packageAt(parent);
    cache.set(dir, bundled);
    return bundled;
  };
  const cli = packageAt(self);
  return (dir: string) => {
    const bundled = packageAt(dir);
    return bundled === cli ? undefined : bundled;
  };
};

/** `text` in a fence longer than any run of backticks inside it. */
const fenced = (text: string) => {
  const longest = Math.max(0, ...(text.match(/`+/g) ?? []).map((run) => run.length));
  const fence = "`".repeat(Math.max(3, longest + 1));
  return `${fence}text\n${text}\n${fence}`;
};

/** The licenses file: a section for each package, by name, with its license and their text. */
const licensesFile = (packages: ReadonlyArray<BundledPackage>) =>
  [
    "# Licenses",
    "The packages this CLI's bundle holds code of, with their licenses.",
    ...packages.map((bundled) =>
      [
        `## ${idOf(bundled)}`,
        `License: ${bundled.license ?? "none declared"}`,
        ...bundled.licenseTexts.map(fenced),
      ].join("\n\n"),
    ),
  ].join("\n\n") + "\n";

/**
 * Writes `licenses.md` beside the bundle: every package it holds code of
 * other than the CLI in `dir`, with its license, from what the build put in.
 */
const licensesPlugin = (dir: string) =>
  ({
    name: "rk:licenses",
    generateBundle(_options, bundle) {
      const packageOf = packageFinder(Fs.realpathSync(dir));
      const packages = new Map<string, BundledPackage>();
      for (const output of Object.values(bundle)) {
        if (output.type !== "chunk") continue;
        for (const id of output.moduleIds) {
          // Rolldown's own modules have no file.
          if (!Path.isAbsolute(id)) continue;
          const bundled = packageOf(Path.dirname(id.replace(/\?.*$/, "")));
          if (bundled === undefined) continue;
          packages.set(idOf(bundled), bundled);
        }
      }
      const sorted = [...packages.values()].sort(
        (a, b) => a.name.localeCompare(b.name) || idOf(a).localeCompare(idOf(b)),
      );
      this.emitFile({ type: "asset", fileName: "licenses.md", source: licensesFile(sorted) });
    },
  }) satisfies TsdownPlugin;

export const cliPack = {
  entry: { bin: "src/bin.ts" },
  outDir: "dist",
  format: "esm",
  platform: "node",
  fixedExtension: true,
  sourcemap: true,
  // License comments stay with the code they cover.
  outputOptions: { comments: { legal: true, annotation: false, jsdoc: false } },
  dts: false,
  plugins: [licensesPlugin(import.meta.dirname)],
  get deps() {
    return { onlyBundle: onlyBundle(bundleable(import.meta.dirname)), onlyImport: [] };
  },
} satisfies PackUserConfig;
