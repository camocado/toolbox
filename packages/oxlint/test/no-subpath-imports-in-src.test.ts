import * as NoSubpathImportsInSrc from "#src/internal/rules/no-subpath-imports-in-src";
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

const subpath = (specifier: string, relative: string) => ({
  messageId: "subpath",
  data: { specifier, relative },
});

Tester.tester.run("no-subpath-imports-in-src", NoSubpathImportsInSrc.rule, {
  valid: [
    { code: `import * as Json from "./internal/json.ts";`, filename: library("src", "Draft.ts") },
    // An entry of the package's own, which isn't the one for tests.
    { code: `import * as Data from "#data/zones";`, filename: library("src", "Draft.ts") },
    // Tests, one in src/ included: no-tests-in-src says to move it.
    { code: `import * as Plan from "#src/Plan";`, filename: cli("test", "Plan.test.ts") },
    { code: `import * as Plan from "#src/Plan";`, filename: cli("src", "Plan.test.ts") },
  ],
  invalid: [
    {
      code: `import * as Json from "#src/internal/json";`,
      filename: library("src", "Draft.ts"),
      errors: [
        {
          message:
            "'#src/internal/json' is for tests only, and breaks once the package is installed: import './internal/json.ts'.",
        },
      ],
    },
    {
      code: `import type { Draft } from "#src/Draft";`,
      filename: cli("src", "repo", "Plan.ts"),
      errors: [subpath("#src/Draft", "../Draft.ts")],
    },
    {
      code: `export * from "#src/Draft";`,
      filename: library("src", "index.ts"),
      errors: [subpath("#src/Draft", "./Draft.ts")],
    },
  ],
});
