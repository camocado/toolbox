import { expect, it } from "@effect/vitest";
import * as LintRepo from "./utils/lint-repo.ts";

/** What `no-restricted-imports` reports about `code`, in `file`, with `pattern` over the module. */
const reported = (pattern: string, file: string, code: string) =>
  LintRepo.reportsOf({
    module: "RestrictedImports",
    rule: "no-restricted-imports",
    options: `{ patterns: [${pattern}] }`,
    file,
    code,
  });

it("relativeSrc reports a relative import into src/, and not one of a test's own helpers", () => {
  const code =
    'import "../src/Json.ts";\nimport "./utils/testRepo.ts";\nimport "../../b/src/Other.ts";\n';
  const help =
    "Import the package by its name and public modules, or an internal module as #src/<path>, not a relative path into src/.";
  expect(reported("RestrictedImports.relativeSrc", "packages/a/test/Json.test.ts", code)).toEqual([
    {
      line: 1,
      message: "'../src/Json.ts' import is restricted from being used by a pattern.",
      help,
    },
    {
      line: 3,
      message: "'../../b/src/Other.ts' import is restricted from being used by a pattern.",
      help,
    },
  ]);
});

it("srcImportInSrc reports #src/, and not a relative import", () => {
  const code = 'import "#src/Json";\nimport "./Json.ts";\n';
  expect(reported("RestrictedImports.srcImportInSrc", "packages/a/src/Main.ts", code)).toEqual([
    {
      line: 1,
      message: "'#src/Json' import is restricted from being used by a pattern.",
      help: "#src/ is for tests only: import a module in src/ by its relative path.",
    },
  ]);
});
