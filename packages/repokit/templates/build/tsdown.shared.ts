/**
 * How each Public package builds, by its kind. rk writes and keeps this file:
 * `rk pkg check` reports a change to it, and `rk pkg check --fix` writes it back.
 * Each package's own `tsdown.config.ts` calls `build` with its kind.
 */
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { dirname, join } from "node:path";
import { defineConfig, type UserConfig } from "tsdown";

/** What a package is: a CLI is only run, never imported. */
export type Kind = "cli";

/** The names a manifest lists in `fields`. */
const namesIn = (manifest: Record<string, unknown>, fields: ReadonlyArray<string>) =>
  fields.flatMap((field) => {
    const listed = manifest[field];
    return typeof listed === "object" && listed !== null ? Object.keys(listed) : [];
  });

const readManifest = (dir: string): Record<string, unknown> =>
  JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));

/** The folder of the package `name` as Node resolves it from `from`; none when it isn't installed. */
const installed = (name: string, from: string): string | undefined => {
  for (let dir = from; ; dir = dirname(dir)) {
    const candidate = join(dir, "node_modules", name);
    if (existsSync(join(candidate, "package.json"))) return realpathSync(candidate);
    if (dirname(dir) === dir) return undefined;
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
 */
export const build = (kind: Kind): UserConfig => {
  const dir = process.cwd();
  switch (kind) {
    case "cli":
      return defineConfig({
        entry: { bin: "src/bin.ts" },
        outDir: "dist",
        format: "esm",
        platform: "node",
        fixedExtension: true,
        sourcemap: true,
        dts: false,
        clean: true,
        deps: { onlyBundle: exactly(bundleable(dir)), onlyImport: [] },
      });
  }
};
