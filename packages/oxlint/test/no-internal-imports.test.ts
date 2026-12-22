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
/** A package that isn't a CLI but exports no module either. */
const closed = Tester.inPackage({
  name: "@acme/closed",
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
    // A package that exports no modules has no other way in: one whose exports
    // is only its manifest, a CLI or not, and one with no exports at all.
    { code: `import * as Plan from "#src/Plan";`, filename: cli("test", "Plan.test.ts") },
    { code: `import * as Plan from "#src/repo/Plan";`, filename: cli("test", "utils", "plans.ts") },
    { code: `import * as Plan from "#src/Plan";`, filename: closed("test", "Plan.test.ts") },
    { code: `import * as Page from "#src/Page";`, filename: app("test", "Page.test.ts") },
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
          message:
            "'#src/internal/json' is an internal module: test a Library through its public modules and a CLI through its commands (node_modules/@camocado/oxlint/ai-docs/RULES.md). Where a test needs it, say why: /* oxlint-disable camocado/no-internal-imports -- <reason> */",
        },
      ],
    },
    // A Library's public module has a name to import it by.
    {
      code: `import * as Draft from "#src/Draft";`,
      filename: testFile,
      errors: [
        {
          message:
            "'#src/Draft' reaches into src/: import a Library's public modules by the package's name, as its consumers do (node_modules/@camocado/oxlint/ai-docs/RULES.md). Where a test needs a module it doesn't export, say why: /* oxlint-disable camocado/no-internal-imports -- <reason> */",
        },
      ],
    },
    // One whose exports is a single module is a Library too.
    {
      code: `import * as Draft from "#src/Draft";`,
      filename: Tester.inPackage({ name: "@acme/b", exports: "./src/index.ts" })(
        "test",
        "Draft.test.ts",
      ),
      errors: [{ messageId: "publicModule", data: { specifier: "#src/Draft" } }],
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
