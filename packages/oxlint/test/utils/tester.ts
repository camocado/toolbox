import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterAll, describe, it } from "@effect/vitest";
import { RuleTester } from "vite-plus/lint/plugins-dev";

/**
 * The rule tester, on vitest, and ways to place a test's file. The rules
 * read only `package.json` files from disk, so a test's file needs no file
 * behind it.
 */
RuleTester.describe = describe;
RuleTester.it = it;

export const tester = new RuleTester();

/**
 * A path inside one of the fixture's packages: `app`, `lib` and one
 * without a name, `nameless`, side by side in `fixtures/repo/packages`.
 */
export const inPackages = (...segments: ReadonlyArray<string>) =>
  path.join(import.meta.dirname, "..", "fixtures", "repo", "packages", ...segments);

/**
 * A package with `manifest` as its `package.json`, in a fresh directory, or
 * no `package.json` at all when `manifest` is `undefined`. Each of `linked` is
 * a package's manifest in its `node_modules`, where pnpm links what it lists.
 * Gives a path inside it. The directory goes once the file's tests have run.
 */
export const inPackage = (
  manifest: object | undefined,
  linked: Readonly<Record<string, object>> = {},
) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "oxlint-"));
  afterAll(() => fs.rmSync(dir, { recursive: true }));
  if (manifest !== undefined) {
    fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify(manifest));
  }
  for (const [name, linkedManifest] of Object.entries(linked)) {
    const linkedDir = path.join(dir, "node_modules", name);
    fs.mkdirSync(linkedDir, { recursive: true });
    fs.writeFileSync(path.join(linkedDir, "package.json"), JSON.stringify(linkedManifest));
  }
  return (...segments: ReadonlyArray<string>) => path.join(dir, ...segments);
};

/** The entry that leads to a package's `src/`, for its tests. */
const imports = { "#src/*": "./src/*.ts" };

/** A Library, `@acme/a`, whose `exports` open every module but its internal ones. Gives a path inside it. */
export const inLibrary = () =>
  inPackage({
    name: "@acme/a",
    imports,
    exports: { "./package.json": "./package.json", "./*": "./src/*.ts", "./internal/*": null },
  });

/** A CLI, `@acme/cli`, which exports no module. Gives a path inside it. */
export const inCli = () =>
  inPackage({
    name: "@acme/cli",
    bin: { acme: "./src/bin.ts" },
    imports,
    exports: { "./package.json": "./package.json" },
  });

/** A private app, `@acme/app`, with no `exports`. Gives a path inside it. */
export const inApp = () => inPackage({ name: "@acme/app", private: true, imports });

/**
 * A package, `@acme/closed`, that exports only its manifest and has no `bin`:
 * neither a Library nor a CLI, so an app to the rules. Gives a path inside it.
 */
export const inClosedPackage = () =>
  inPackage({ name: "@acme/closed", exports: { "./package.json": "./package.json" } });
