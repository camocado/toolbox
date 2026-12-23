import * as NoPrivateImports from "#src/internal/rules/no-private-imports";
import * as Tester from "./utils/tester.ts";

/** What pnpm links into a package's node_modules: private and public Repo packages, and one from npm. */
const linked = {
  "@repo/b": { name: "@repo/b", private: true },
  "@repo/tooling": { name: "@repo/tooling", private: true },
  "@acme/c": { name: "@acme/c" },
  effect: { name: "effect" },
};

/** A public package listing private packages in its shipped fields and in devDependencies. */
const pub = Tester.inPackage(
  {
    name: "@acme/a",
    dependencies: { "@repo/b": "workspace:*", "@acme/c": "workspace:*", effect: "catalog:effect" },
    devDependencies: { "@repo/tooling": "workspace:*" },
  },
  linked,
);
const shipped = pub("src", "index.ts");
const nested = pub("src", "deep", "module.ts");
const testFile = pub("test", "index.test.ts");
const testInSrc = pub("src", "index.test.ts");

/** A private package listing the same: nobody installs it. */
const priv = Tester.inPackage(
  {
    name: "@repo/web",
    private: true,
    dependencies: { "@repo/b": "workspace:*" },
  },
  linked,
)("src", "main.ts");

/** A public CLI, which ships one bundle with @repo/b inside: nobody has to install it. */
const cli = Tester.inPackage(
  {
    name: "@acme/cli",
    bin: { acme: "./dist/bin.js" },
    exports: { "./package.json": "./package.json" },
    devDependencies: { "@repo/b": "workspace:*" },
  },
  linked,
)("src", "bin.ts");

/** A `bin` beside a `.` export: other code imports it, so it is a Library. */
const binLibrary = Tester.inPackage(
  {
    name: "@acme/both",
    bin: { both: "./dist/bin.js" },
    exports: { "./package.json": "./package.json", ".": "./dist/index.js" },
    dependencies: { "@repo/b": "workspace:*" },
  },
  linked,
)("src", "index.ts");

/** A public package that doesn't list @repo/b: nothing is linked, so this rule leaves it. */
const unlisting = Tester.inPackage({ name: "@acme/d" })("src", "index.ts");

const fromB = { messageId: "private", data: { name: "@repo/b", importer: "@acme/a" } };
const fromTooling = { messageId: "private", data: { name: "@repo/tooling", importer: "@acme/a" } };

Tester.tester.run("no-private-imports", NoPrivateImports.rule, {
  valid: [
    // A test in src/ doesn't ship: no-tests-in-src says to move it.
    { code: `import * as B from "@repo/b";`, filename: testInSrc },
    // Public Repo packages and npm packages install with it.
    { code: `import * as C from "@acme/c";`, filename: shipped },
    { code: `import { Effect } from "effect";`, filename: shipped },
    { code: `import * as Schema from "effect/Schema";`, filename: nested },
    // Itself, Node's built-ins, and specifiers that name no package.
    { code: `import * as Other from "@acme/a/Other";`, filename: shipped },
    { code: `import * as fs from "node:fs";`, filename: shipped },
    { code: `import * as Format from "./format.ts";`, filename: shipped },
    { code: `import * as Internal from "#src/internal/x";`, filename: shipped },
    // Outside src/, nothing ships.
    { code: `import * as B from "@repo/b";`, filename: testFile },
    { code: `import * as Tooling from "@repo/tooling";`, filename: testFile },
    // A private package's source is never installed from npm.
    { code: `import * as B from "@repo/b";`, filename: priv },
    // A CLI bundles the private packages it imports, types and all.
    { code: `import * as B from "@repo/b";`, filename: cli },
    { code: `import type { B } from "@repo/b";`, filename: cli },
    // Not listed, so not linked: no-extraneous-dependencies reports it.
    { code: `import * as B from "@repo/b";`, filename: unlisting },
  ],
  invalid: [
    { code: `import * as B from "@repo/b";`, filename: shipped, errors: [fromB] },
    { code: `import "@repo/b";`, filename: nested, errors: [fromB] },
    { code: `import { x } from "@repo/b/x";`, filename: shipped, errors: [fromB] },
    { code: `import text from "@repo/b/README.md?raw";`, filename: shipped, errors: [fromB] },
    // Types stay in the .d.ts, so a type-only import is reported too.
    { code: `import type { B } from "@repo/b";`, filename: shipped, errors: [fromB] },
    { code: `import { type B } from "@repo/b";`, filename: shipped, errors: [fromB] },
    { code: `export type B = typeof import("@repo/b");`, filename: shipped, errors: [fromB] },
    // Re-exports.
    { code: `export * from "@repo/b";`, filename: shipped, errors: [fromB] },
    { code: `export { x } from "@repo/b/x";`, filename: shipped, errors: [fromB] },
    { code: `export type * from "@repo/b";`, filename: shipped, errors: [fromB] },
    // Dynamic import of a string literal.
    { code: `const b = await import("@repo/b");`, filename: shipped, errors: [fromB] },
    // A bin beside a "." export is a Library, held to the rule.
    {
      code: `import * as B from "@repo/b";`,
      filename: binLibrary,
      errors: [{ messageId: "private", data: { name: "@repo/b", importer: "@acme/both" } }],
    },
    // Whichever field lists it: devDependencies too, types only or not.
    { code: `import * as Tooling from "@repo/tooling";`, filename: shipped, errors: [fromTooling] },
    { code: `import type { T } from "@repo/tooling";`, filename: shipped, errors: [fromTooling] },
  ],
});
