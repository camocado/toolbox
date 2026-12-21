import * as NoInternalImports from "#src/internal/rules/no-internal-imports";
import * as Tester from "./utils/tester.ts";

const library = Tester.inPackage({ name: "@acme/a", imports: { "#src/*": "./src/*.ts" } });
const testFile = library("test", "Draft.test.ts");
const helper = library("test", "utils", "testRepo.ts");
const internalModule = library("src", "internal", "json.ts");

const internal = (specifier: string) => ({ messageId: "internal", data: { specifier } });

Tester.tester.run("no-internal-imports", NoInternalImports.rule, {
  valid: [
    // A package's public modules, by its name, and another package.
    { code: `import * as Draft from "@acme/a/Draft";`, filename: testFile },
    { code: `import { Effect } from "effect";`, filename: testFile },
    // The test's own helpers and data.
    { code: `import * as TestRepo from "./utils/testRepo.ts";`, filename: testFile },
    { code: `import * as Sample from "#fixtures/sample";`, filename: testFile },
    // src/ is not this rule's concern: no-restricted-imports keeps #src/ out of it.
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
            "'#src/internal/json' reaches into src/: test a Library through its public modules and a CLI through its commands (ai-docs/TESTING.md). Where a test needs an internal module, say why: /* oxlint-disable camocado/no-internal-imports -- <reason> */",
        },
      ],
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
