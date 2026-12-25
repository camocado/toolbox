import * as LibraryImportsByName from "#src/internal/rules/library-imports-by-name";
import * as Tester from "./utils/tester.ts";

const library = Tester.inLibrary();
const cli = Tester.inCli();
/** A package that isn't a CLI but exports no module either. */
const closed = Tester.inClosedPackage();
const testFile = library("test", "Draft.test.ts");
const helper = library("test", "utils", "testRepo.ts");

const byName = (specifier: string) => ({
  messageId: "byName",
  data: { specifier, name: "@acme/a" },
});

Tester.tester.run("library-imports-by-name", LibraryImportsByName.rule, {
  valid: [
    { code: `import * as Draft from "@acme/a/Draft";`, filename: testFile },
    { code: `import { Effect } from "effect";`, filename: testFile },
    { code: `import * as TestRepo from "./utils/testRepo.ts";`, filename: testFile },
    // An internal module has no name to import it by.
    { code: `import * as Json from "#src/internal/json";`, filename: testFile },
    { code: `import * as Json from "../src/repo/internal/json.ts";`, filename: testFile },
    // Nor does any module of a package that exports none.
    { code: `import * as Plan from "#src/Plan";`, filename: cli("test", "Plan.test.ts") },
    { code: `import * as Plan from "../src/Plan.ts";`, filename: cli("test", "Plan.test.ts") },
    { code: `import * as Plan from "#src/Plan";`, filename: closed("test", "Plan.test.ts") },
    {
      code: `import * as Plan from "#src/Plan";`,
      filename: Tester.inPackage({ name: "@acme/a", exports: null })("test", "Plan.test.ts"),
    },
    // Data has no name to import it by either.
    { code: `import schema from "../src/schema.json";`, filename: testFile },
    // A module in src/.
    { code: `import * as Json from "./Json.ts";`, filename: library("src", "Draft.ts") },
  ],
  invalid: [
    {
      code: `import * as Draft from "#src/Draft";`,
      filename: testFile,
      errors: [
        {
          message:
            "'#src/Draft' reaches past the package's exports: import a Library's public modules by its name, @acme/a, as its consumers do. Where a test needs one it doesn't export, import it as #src/<path>, turn this rule off for the import, and say why.",
        },
      ],
    },
    {
      code: `import * as Draft from "../src/Draft.ts";`,
      filename: testFile,
      errors: [byName("../src/Draft.ts")],
    },
    {
      code: `import * as Draft from "../../src/repo/Draft.ts";`,
      filename: helper,
      errors: [byName("../../src/repo/Draft.ts")],
    },
    { code: `import * as A from "../src";`, filename: testFile, errors: [byName("../src")] },
    // Whatever kind of module it is, and with a dot in its name.
    ...["Button.tsx", "Button.jsx", "Draft.mts", "Draft.js", "Draft.schema.ts"].map((file) => ({
      code: `import * as Module from "../src/${file}";`,
      filename: testFile,
      errors: [byName(`../src/${file}`)],
    })),
    // One whose exports is a single module is a Library too.
    {
      code: `import * as Draft from "#src/Draft";`,
      filename: Tester.inPackage({ name: "@acme/a", exports: "./src/index.ts" })(
        "test",
        "Draft.test.ts",
      ),
      errors: [byName("#src/Draft")],
    },
    // On the statement's first line, where a comment above it turns the rule off.
    {
      code: `import {\n  draft,\n} from "#src/Draft";`,
      filename: testFile,
      errors: [{ ...byName("#src/Draft"), line: 1 }],
    },
    // Its types too.
    {
      code: `import type { Draft } from "#src/Draft";`,
      filename: testFile,
      errors: [byName("#src/Draft")],
    },
  ],
});
