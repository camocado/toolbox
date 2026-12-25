import * as NoExtraneousDependencies from "#src/internal/rules/no-extraneous-dependencies";
import * as Tester from "./utils/tester.ts";

/** A package listing one package in each field. */
const app = Tester.inPackage({
  name: "@repo/app",
  dependencies: { effect: "catalog:effect", "@repo/lib": "workspace:*" },
  peerDependencies: { "vite-plus": "^1.7.0" },
  optionalDependencies: { fsevents: "^2.3.0" },
  devDependencies: { vitest: "catalog:tooling" },
});
const shipped = app("src", "index.ts");
const nested = app("src", "deep", "module.ts");
const testFile = app("test", "index.test.ts");
const testInSrc = app("src", "index.test.ts");
const configFile = app("vite.config.ts");

/** A public package listing a private one for its tests: no-private-imports reports it in src/. */
const withPrivateDev = Tester.inPackage(
  { name: "@acme/a", devDependencies: { "@repo/tooling": "workspace:*" } },
  { "@repo/tooling": { name: "@repo/tooling", private: true } },
)("src", "index.ts");

/** A public package listing only the types of two packages, one of them scoped. */
const withTypes = Tester.inPackage({
  name: "@acme/typed",
  dependencies: { "@types/babel__core": "^7.0.0" },
  devDependencies: { "@types/estree": "^1.0.0" },
})("src", "index.ts");

/** A private package, such as a Vite app, which nobody installs: what it ships is its bundle. */
const web = Tester.inPackage({
  name: "@repo/web",
  private: true,
  devDependencies: { effect: "catalog:effect" },
})("src", "main.ts");

/** A CLI, which ships one bundle with every dependency inside, devDependencies too. */
const cli = Tester.inPackage({
  name: "@acme/cli",
  bin: { acme: "./dist/bin.js" },
  exports: { "./package.json": "./package.json" },
  devDependencies: { effect: "catalog:effect" },
})("src", "bin.ts");

/** A CLI that exports nothing at all, its manifest included. */
const closedCli = Tester.inPackage({
  name: "@acme/closed-cli",
  bin: { acme: "./dist/bin.js" },
  exports: {},
  devDependencies: { effect: "catalog:effect" },
})("src", "bin.ts");

/** A CLI that blocks a path too, which opens nothing more than leaving it out. */
const blockedCli = Tester.inPackage({
  name: "@acme/blocked-cli",
  bin: { acme: "./dist/bin.js" },
  exports: { "./package.json": "./package.json", "./internal/*": null },
  devDependencies: { effect: "catalog:effect" },
})("src", "bin.ts");

/** A `bin` beside a `.` export: other code imports it, so it is a Library. */
const binLibrary = Tester.inPackage({
  name: "@acme/both",
  bin: { both: "./dist/bin.js" },
  exports: { "./package.json": "./package.json", ".": "./dist/index.js" },
  devDependencies: { effect: "catalog:effect" },
})("src", "index.ts");

/** Only `./package.json` in its `exports`, but no `bin`: not a CLI, so it ships no bundle. */
const binless = Tester.inPackage({
  name: "@acme/binless",
  exports: { "./package.json": "./package.json" },
  devDependencies: { effect: "catalog:effect" },
})("src", "index.ts");

Tester.tester.run("no-extraneous-dependencies", NoExtraneousDependencies.rule, {
  valid: [
    // Listed for what src/ ships, in any of the shipped fields, by subpath too.
    { code: `import { Effect } from "effect";`, filename: shipped },
    { code: `import * as Schema from "effect/Schema";`, filename: nested },
    { code: `import * as Lib from "@repo/lib/Lib";`, filename: shipped },
    { code: `import type { OxlintConfig } from "vite-plus/lint";`, filename: shipped },
    { code: `import "fsevents";`, filename: shipped },
    { code: `import text from "effect/README.md?raw";`, filename: shipped },
    // Itself, Node's built-ins, and specifiers that name no package.
    { code: `import * as Other from "@repo/app/Other";`, filename: shipped },
    { code: `import * as fs from "node:fs";`, filename: shipped },
    { code: `import * as fs from "fs/promises";`, filename: shipped },
    { code: `import * as Format from "./format.ts";`, filename: shipped },
    { code: `import * as Internal from "#src/internal/x";`, filename: shipped },
    // Outside src/, a devDependency is listed enough.
    { code: `import { describe } from "vitest";`, filename: testFile },
    // A test in src/ doesn't ship: no-tests-in-src says to move it.
    { code: `import { describe } from "vitest";`, filename: testInSrc },
    { code: `import { defineConfig } from "vitest/config";`, filename: configFile },
    // In src/, a devDependency's types only: the import is erased from what ships.
    { code: `import type { TestContext } from "vitest";`, filename: shipped },
    { code: `export type { TestContext } from "vitest";`, filename: shipped },
    { code: `export type * from "vitest";`, filename: shipped },
    { code: `export type Vitest = typeof import("vitest");`, filename: shipped },
    // Types from a listed @types/ package, imported by the name of the package they describe.
    { code: `import type { Node } from "estree";`, filename: withTypes },
    { code: `export type { Node } from "estree";`, filename: withTypes },
    { code: `export type Estree = typeof import("estree");`, filename: withTypes },
    { code: `import type { PluginObj } from "@babel/core";`, filename: withTypes },
    // A private package is never installed, so in its src/ a devDependency is listed enough.
    { code: `import { Effect } from "effect";`, filename: web },
    // A CLI bundles its devDependencies, so in its src/ they are listed enough.
    { code: `import { Effect } from "effect";`, filename: cli },
    { code: `const effect = await import("effect");`, filename: cli },
    { code: `import { Effect } from "effect";`, filename: closedCli },
    { code: `import { Effect } from "effect";`, filename: blockedCli },
    // A private devDependency in src/ is no-private-imports' to report, with its own advice.
    { code: `import * as Tooling from "@repo/tooling";`, filename: withPrivateDev },
    // A file in no package is left alone.
    { code: `import _ from "lodash";`, filename: Tester.inPackage(undefined)("src", "index.ts") },
  ],
  invalid: [
    {
      code: `import _ from "lodash";`,
      filename: web,
      errors: [{ messageId: "unlisted", data: { specifier: "lodash", name: "lodash" } }],
    },
    {
      code: `import _ from "lodash";`,
      filename: shipped,
      errors: [{ messageId: "unlisted", data: { specifier: "lodash", name: "lodash" } }],
    },
    {
      code: `import * as Fp from "lodash/fp";`,
      filename: testFile,
      errors: [
        {
          message:
            "'lodash/fp' is not in this package's package.json, the nearest one above this file: add lodash to it, or don't import it. It goes in devDependencies when only tests, config or a CLI's bundle use it; otherwise in peerDependencies when a Library's consumers bring it, such as effect, or else in dependencies.",
        },
      ],
    },
    {
      code: `import { recommended } from "@camocado/oxlint";`,
      filename: configFile,
      errors: [
        {
          messageId: "unlisted",
          data: { specifier: "@camocado/oxlint", name: "@camocado/oxlint" },
        },
      ],
    },
    {
      code: `import text from "lodash?raw";`,
      filename: shipped,
      errors: [{ messageId: "unlisted", data: { specifier: "lodash?raw", name: "lodash" } }],
    },
    {
      code: `export type Fp = typeof import("lodash/fp");`,
      filename: shipped,
      errors: [{ messageId: "unlisted" }],
    },
    {
      // An @types/ package has no code to run, so it covers types alone.
      code: `import * as Estree from "estree";`,
      filename: withTypes,
      errors: [{ messageId: "unlisted", data: { specifier: "estree", name: "estree" } }],
    },
    {
      code: `import type { Root } from "hast";`,
      filename: withTypes,
      errors: [{ messageId: "unlisted", data: { specifier: "hast", name: "hast" } }],
    },
    {
      code: `import { defineConfig } from "vitest/config";`,
      filename: shipped,
      errors: [
        {
          message:
            "'vitest/config' is only in devDependencies, which don't install with this package: move vitest to peerDependencies when a Library's consumers bring it, such as effect, or else to dependencies. When only its types are used, `import type` is enough.",
        },
      ],
    },
    {
      // An inline `type` keeps the import: verbatimModuleSyntax emits `import {} from "vitest"`.
      code: `import { type TestContext } from "vitest";`,
      filename: nested,
      errors: [{ messageId: "devOnly" }],
    },
    {
      code: `const vitest = await import("vitest");`,
      filename: shipped,
      errors: [{ messageId: "devOnly" }],
    },
    {
      code: `export * from "vitest";`,
      filename: shipped,
      errors: [{ messageId: "devOnly" }],
    },
    {
      code: `export { describe } from "vitest";`,
      filename: shipped,
      errors: [{ messageId: "devOnly" }],
    },
    {
      // A bin beside a "." export is a Library, held to the rule.
      code: `import { Effect } from "effect";`,
      filename: binLibrary,
      errors: [{ messageId: "devOnly", data: { specifier: "effect", name: "effect" } }],
    },
    {
      // Without a bin it is no CLI, whatever its exports.
      code: `import { Effect } from "effect";`,
      filename: binless,
      errors: [{ messageId: "devOnly", data: { specifier: "effect", name: "effect" } }],
    },
    {
      // A CLI still lists what it imports.
      code: `import _ from "lodash";`,
      filename: cli,
      errors: [{ messageId: "unlisted", data: { specifier: "lodash", name: "lodash" } }],
    },
  ],
});
