import * as NamespaceImports from "#src/internal/rules/namespace-imports";
import * as Tester from "./utils/tester.ts";

const filename = Tester.inPackages("app", "src", "index.ts");
const errors = [{ messageId: "severalByName" }];

Tester.tester.run("namespace-imports", NamespaceImports.rule, {
  valid: [
    { code: `import * as Plan from "./plan.ts";`, filename },
    { code: `import type * as Plan from "./plan.ts";`, filename },
    { code: `import { create } from "./plan.ts";`, filename },
    { code: `import { create as make } from "./plan.ts";`, filename },
    { code: `import pkg from "../package.json" with { type: "json" };`, filename },
    { code: `import "./setup.ts";`, filename },
    // One export of each module.
    { code: `import { create } from "./plan.ts"; import { read } from "./file.ts";`, filename },
    // The same export twice, as a type and a value.
    {
      code: `import type { Plan } from "./plan.ts"; import { Plan as P } from "./plan.ts";`,
      filename,
    },
    // Two kinds of file with one name.
    { code: `import { a } from "./plan.ts"; import { b } from "./plan.json";`, filename },
    // A namespace twice, as a type and a value.
    {
      code: `import type * as Plan from "./plan.ts"; import * as P from "./plan.ts";`,
      filename,
    },
    // An entry point's exports may be namespaces themselves, as another package's may.
    { code: `import { Draft, Json } from "./index.ts";`, filename },
    { code: `import { Draft, Json } from "..";`, filename },
    { code: `import { Draft, Json } from "@repo/lib";`, filename },
    { code: `import { Effect, Layer } from "effect";`, filename },
    { code: `import { join, resolve } from "node:path";`, filename },
    // A re-export names what the module exports, not what the file uses.
    { code: `export { create, check } from "./plan.ts";`, filename },
  ],
  invalid: [
    {
      code: `import { create, check } from "./plan.ts";`,
      filename,
      errors: [
        {
          message:
            "create, check are all from './plan.ts': import a module you take more than one export from as a namespace, with import * as.",
        },
      ],
    },
    { code: `import { create, type Plan } from "../plan.ts";`, filename, errors },
    { code: `import type { Plan, Step } from "./plan.ts";`, filename, errors },
    { code: `import { create, check } from "#src/plan";`, filename, errors },
    { code: `import plan, { check } from "./plan.ts";`, filename, errors },
    // One module, spelled two ways.
    {
      code: `import { create } from "./plan";\nimport { check } from "../src/plan.ts";`,
      filename,
      errors: [{ messageId: "severalByName", line: 2 }],
    },
    // By name beside its own namespace, in either order.
    {
      code: `import * as Plan from "./plan.ts";\nimport { create } from "./plan.ts";`,
      filename,
      errors: [
        {
          message:
            "create is from './plan.ts', which this file also imports as Plan: use it from the namespace.",
          line: 2,
        },
      ],
    },
    {
      code: `import { create } from "./plan.ts";\nimport * as Plan from "./plan.ts";`,
      filename,
      errors: [{ messageId: "besideNamespace", line: 2 }],
    },
    // Split over two imports, reported once, at the second.
    {
      code: `import type { Plan } from "./plan.ts";\nimport { create } from "./plan.ts";`,
      filename,
      errors: [{ messageId: "severalByName", line: 2 }],
    },
  ],
});
