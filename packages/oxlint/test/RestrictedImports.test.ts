import { expect, it } from "@effect/vitest";
import * as LintRepo from "./utils/lintRepo.ts";

/** A Repo whose `no-restricted-imports` holds `pattern`, an expression over the module. */
const config = (pattern: string) =>
  `import * as RestrictedImports from "@camocado/oxlint/RestrictedImports";\nexport default { lint: { plugins: [], rules: { "no-restricted-imports": ["error", { patterns: [${pattern}] }] } } };\n`;

/** The lines reported about `file`, holding `code`, by line: its line and text. */
const reported = (pattern: string, file: string, code: string) =>
  LintRepo.lint(config(pattern), { [file]: code }).map((line) =>
    line.replace(/^[^:]+:(\d+):\d+: (.*) \[Error\/eslint\(no-restricted-imports\)\]$/, "$1: $2"),
  );

it("relativeSrc reports a relative import into src/, and not one of a test's own helpers", () => {
  const code =
    'import "../src/Json.ts";\nimport "./utils/testRepo.ts";\nimport "../../b/src/Other.ts";\n';
  expect(reported("RestrictedImports.relativeSrc", "packages/a/test/Json.test.ts", code)).toEqual([
    "1: '../src/Json.ts' import is restricted from being used by a pattern.",
    "3: '../../b/src/Other.ts' import is restricted from being used by a pattern.",
  ]);
});

it("srcImportInSrc reports #src/, and not a relative import", () => {
  const code = 'import "#src/Json";\nimport "./Json.ts";\n';
  expect(reported("RestrictedImports.srcImportInSrc", "packages/a/src/Main.ts", code)).toEqual([
    "1: '#src/Json' import is restricted from being used by a pattern.",
  ]);
});
