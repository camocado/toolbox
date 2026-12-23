import * as NoRelativePackageImports from "#src/internal/rules/no-relative-package-imports";
import * as path from "node:path";
import * as Tester from "./utils/tester.ts";

const appFile = Tester.inPackages("app", "src", "index.ts");

/** A package whose package.json has no name, and a file in no package, beside it. */
const nameless = Tester.inPackage({})("src", "index.ts");
const outside = Tester.inPackage(undefined)("outside.ts");
const relativeTo = (file: string) => path.relative(path.dirname(nameless), file);

Tester.tester.run("no-relative-package-imports", NoRelativePackageImports.rule, {
  valid: [
    { code: `import * as Format from "./format.ts";`, filename: appFile },
    { code: `import pkg from "../package.json" with { type: "json" };`, filename: appFile },
    {
      code: `import * as Deep from "../../app/src/internal/deep.ts";`,
      filename: Tester.inPackages("app", "src", "nested", "file.ts"),
    },
    // The package's own folder.
    { code: `import * as App from "..";`, filename: appFile },
    { code: `import * as Lib from "@repo/lib/Lib";`, filename: appFile },
    { code: `import * as fs from "node:fs";`, filename: appFile },
  ],
  invalid: [
    {
      code: `import * as Lib from "../../lib/src/Lib.ts";`,
      filename: appFile,
      errors: [
        {
          message:
            "'../../lib/src/Lib.ts' leaves this package for ../lib: import it by its package name instead (@repo/lib).",
        },
      ],
    },
    // Another package's folder, with no file in it named.
    {
      code: `import * as Lib from "../../../lib";`,
      filename: Tester.inPackages("app", "src", "internal", "deep.ts"),
      errors: [
        {
          message:
            "'../../../lib' leaves this package for ../lib: import it by its package name instead (@repo/lib).",
        },
      ],
    },
    {
      code: `import * as Outside from "${relativeTo(outside)}";`,
      filename: nameless,
      errors: [
        {
          message: `'${relativeTo(outside)}' leaves this package for outside any package: import it by its package name instead.`,
        },
      ],
    },
    {
      code: `import * as Nameless from "../../nameless/src/index.ts";`,
      filename: appFile,
      errors: [
        {
          message:
            "'../../nameless/src/index.ts' leaves this package for ../nameless: import it by its package name instead.",
        },
      ],
    },
    {
      code: `import rootConfig from "../../vite.config.ts";`,
      filename: Tester.inPackages("app", "vite.config.ts"),
      errors: [{ messageId: "leavesPackage" }],
    },
    {
      code: `import * as Lib from "../lib/vite.config.ts";`,
      filename: Tester.inPackages("app", "vite.config.ts"),
      errors: [{ messageId: "leavesPackage" }],
    },
    {
      code: `export * from "../../lib/src/Lib.ts";`,
      filename: appFile,
      errors: [{ messageId: "leavesPackage" }],
    },
    {
      code: `export { lib } from "../../lib/src/Lib.ts";`,
      filename: appFile,
      errors: [{ messageId: "leavesPackage" }],
    },
    {
      code: `const lib = await import("../../lib/src/Lib.ts");`,
      filename: appFile,
      errors: [{ messageId: "leavesPackage" }],
    },
    {
      code: `export type Lib = typeof import("../../lib/src/Lib.ts");`,
      filename: appFile,
      errors: [{ messageId: "leavesPackage" }],
    },
  ],
});
