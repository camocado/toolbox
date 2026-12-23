import * as NoInternalImports from "#src/internal/rules/no-internal-imports";
import * as Tester from "./utils/tester.ts";

const imports = { "#src/*": "./src/*.ts" };
const library = Tester.inPackage({
  name: "@acme/a",
  imports,
  exports: { "./package.json": "./package.json", "./*": "./src/*.ts", "./internal/*": null },
});
const cli = Tester.inPackage({
  name: "@acme/cli",
  bin: { acme: "./src/bin.ts" },
  imports,
  exports: { "./package.json": "./package.json" },
});
const app = Tester.inPackage({ name: "@acme/app", private: true, imports });
const testFile = library("test", "Draft.test.ts");
const helper = library("test", "utils", "testRepo.ts");
const internalModule = library("src", "internal", "json.ts");

const internal = (specifier: string) => ({ messageId: "internal", data: { specifier } });

Tester.tester.run("no-internal-imports", NoInternalImports.rule, {
  valid: [
    // A package's public modules, by its name, and another package.
    { code: `import * as Draft from "@acme/a/Draft";`, filename: testFile },
    { code: `import { Effect } from "effect";`, filename: testFile },
    // A module in no internal/ folder, whose path is other rules' to check.
    { code: `import * as Draft from "#src/Draft";`, filename: testFile },
    { code: `import * as Draft from "../src/Draft.ts";`, filename: testFile },
    { code: `import * as Internals from "#src/internals/Draft";`, filename: testFile },
    { code: `import * as Plan from "#src/Plan";`, filename: cli("test", "Plan.test.ts") },
    // The test's own helpers and data.
    { code: `import * as TestRepo from "./utils/testRepo.ts";`, filename: testFile },
    { code: `import * as Sample from "#fixtures/sample";`, filename: testFile },
    // A module in src/ is not this rule's concern.
    { code: `import * as Json from "#src/internal/json";`, filename: internalModule },
    // A test/ folder that isn't its package's own, such as one inside src/.
    {
      code: `import * as Json from "#src/internal/json";`,
      filename: library("src", "test", "x.ts"),
    },
    // A file in no package.
    {
      code: `import * as Json from "#src/internal/json";`,
      filename: Tester.inPackage(undefined)("test", "x.test.ts"),
    },
  ],
  invalid: [
    {
      code: `import * as Json from "#src/internal/json";`,
      filename: testFile,
      errors: [
        {
          message: [
            "'#src/internal/json' is an internal module. Test what it does through a Library's public modules, or a CLI's commands. Import it only if all of these hold:",
            "- It has a contract of its own, such as a parser's or a path helper's.",
            "- It has many cases, and reaching them through the public API is slow or impractical.",
            "- No test at the public API already covers them.",
            "That it is easier, or not exported, is no reason. If they all hold, put this above the import:",
            "// oxlint-disable-next-line camocado/no-internal-imports -- <the contract, and why the public API can't reach its cases>",
          ].join("\n"),
        },
      ],
    },
    // By a relative path too, and in another package.
    {
      code: `import * as Json from "../src/internal/json.ts";`,
      filename: testFile,
      errors: [internal("../src/internal/json.ts")],
    },
    {
      code: `import * as Json from "../../src/repo/internal/json.ts";`,
      filename: helper,
      errors: [internal("../../src/repo/internal/json.ts")],
    },
    {
      code: `import * as Json from "@acme/other/internal/json";`,
      filename: testFile,
      errors: [internal("@acme/other/internal/json")],
    },
    // On the statement's first line, where a comment above it turns the rule off.
    {
      code: `import {\n  parse,\n} from "#src/internal/json";`,
      filename: testFile,
      errors: [{ ...internal("#src/internal/json"), line: 1 }],
    },
    // A source folder's internal/ is held as the root's is, and in every package.
    {
      code: `import * as Json from "#src/repo/internal/json";`,
      filename: testFile,
      errors: [internal("#src/repo/internal/json")],
    },
    {
      code: `import * as Json from "#src/internal/json";`,
      filename: cli("test", "json.test.ts"),
      errors: [internal("#src/internal/json")],
    },
    {
      code: `import * as Json from "#src/repo/internal/json";`,
      filename: cli("test", "json.test.ts"),
      errors: [internal("#src/repo/internal/json")],
    },
    {
      code: `import * as Json from "#src/internal/json";`,
      filename: app("test", "json.test.ts"),
      errors: [internal("#src/internal/json")],
    },
    // A helper is held to it too.
    {
      code: `import * as Repo from "#src/internal/repo";`,
      filename: helper,
      errors: [internal("#src/internal/repo")],
    },
    // Every way to name a module: types, re-exports and dynamic imports.
    {
      code: `import type { Json } from "#src/internal/json";`,
      filename: testFile,
      errors: [internal("#src/internal/json")],
    },
    {
      code: `export * from "#src/internal/json";`,
      filename: helper,
      errors: [internal("#src/internal/json")],
    },
    {
      code: `const json = await import("#src/internal/json");`,
      filename: testFile,
      errors: [internal("#src/internal/json")],
    },
    {
      code: `type Json = typeof import("#src/internal/json");`,
      filename: testFile,
      errors: [internal("#src/internal/json")],
    },
  ],
});
