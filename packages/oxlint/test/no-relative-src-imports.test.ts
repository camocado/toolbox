import * as NoRelativeSrcImports from "#src/internal/rules/no-relative-src-imports";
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
const libraryTest = library("test", "Draft.test.ts");
const libraryHelper = library("test", "utils", "testRepo.ts");
const cliTest = cli("test", "Plan.test.ts");

const relative = (specifier: string, subpath: string) => ({
  messageId: "relative",
  data: { specifier, subpath },
});

Tester.tester.run("no-relative-src-imports", NoRelativeSrcImports.rule, {
  valid: [
    { code: `import * as Plan from "#src/repo/Plan";`, filename: cliTest },
    // Whether a test may import an internal module is no-internal-imports' to say.
    { code: `import * as Json from "#src/internal/json";`, filename: libraryTest },
    // A Library's public module goes by the package's name: library-imports-by-name reports it.
    { code: `import * as Draft from "../src/Draft.ts";`, filename: libraryTest },
    // The test's own helpers and data.
    { code: `import * as TestRepo from "./utils/testRepo.ts";`, filename: cliTest },
    { code: `import * as Sample from "./fixtures/src/sample.ts";`, filename: cliTest },
    // What #src/* can't lead to, since it only opens .ts files.
    { code: `import { Page } from "../src/Page.tsx";`, filename: app("test", "Page.test.tsx") },
    { code: `import schema from "../src/schema.json";`, filename: cliTest },
    // Another package's src/ is no-relative-package-imports' to report.
    { code: `import * as Other from "../../b/src/Other.ts";`, filename: cliTest },
    // A module in src/, one in a test/ folder there, and a file in no package.
    { code: `import * as Json from "./Json.ts";`, filename: cli("src", "Plan.ts") },
    { code: `import * as Json from "../Json.ts";`, filename: cli("src", "test", "x.ts") },
    {
      code: `import * as Json from "../src/Json.ts";`,
      filename: Tester.inPackage(undefined)("test", "x.test.ts"),
    },
  ],
  invalid: [
    {
      code: `import * as Plan from "../src/repo/Plan.ts";`,
      filename: cliTest,
      errors: [
        {
          message:
            "'../src/repo/Plan.ts' is a relative path into src/: a test imports it as '#src/repo/Plan'.",
        },
      ],
    },
    {
      code: `import * as Plan from "../src/Plan";`,
      filename: cliTest,
      errors: [relative("../src/Plan", "#src/Plan")],
    },
    {
      code: `import * as Page from "../src/Page.ts";`,
      filename: app("test", "Page.test.ts"),
      errors: [relative("../src/Page.ts", "#src/Page")],
    },
    // The folder itself is its index.
    {
      code: `import * as Main from "../src";`,
      filename: cliTest,
      errors: [relative("../src", "#src/index")],
    },
    // An internal module, a Library's too, from a test and a helper.
    {
      code: `import * as Json from "../src/internal/json.ts";`,
      filename: libraryTest,
      errors: [relative("../src/internal/json.ts", "#src/internal/json")],
    },
    {
      code: `import * as Json from "../../src/repo/internal/json.ts";`,
      filename: libraryHelper,
      errors: [relative("../../src/repo/internal/json.ts", "#src/repo/internal/json")],
    },
    // On the statement's first line, where a comment above it turns the rule off.
    {
      code: `import {\n  plan,\n} from "../src/Plan.ts";`,
      filename: cliTest,
      errors: [{ ...relative("../src/Plan.ts", "#src/Plan"), line: 1 }],
    },
    // A re-export and a dynamic import.
    {
      code: `export * from "../src/Plan.ts";`,
      filename: cliTest,
      errors: [relative("../src/Plan.ts", "#src/Plan")],
    },
    {
      code: `const plan = await import("../src/Plan.ts");`,
      filename: cliTest,
      errors: [relative("../src/Plan.ts", "#src/Plan")],
    },
  ],
});
