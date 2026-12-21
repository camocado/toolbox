import { expect, it } from "@effect/vitest";
import * as LintRepo from "./utils/lintRepo.ts";

/** A Repo whose `no-restricted-properties` holds `entries`, an expression over the module. */
const config = (entries: string) =>
  `import * as RestrictedProperties from "@camocado/oxlint/RestrictedProperties";\nexport default { lint: { plugins: [], rules: { "no-restricted-properties": ["error", ${entries}] } } };\n`;

/** What is reported about `code`, in a module of its own, by line: its file, line and text. */
const reported = (entries: string, code: string) =>
  LintRepo.lint(config(entries), { "packages/a/src/Main.ts": code }).map((line) =>
    line.replace(
      /^packages\/a\/src\/Main\.ts:(\d+):\d+: (.*) \[Error\/eslint\(no-restricted-properties\)\]$/,
      "$1: $2",
    ),
  );

it("fallbackPrompt reports withFallbackPrompt, on whatever it is called", () => {
  const code = "declare const flag: { withFallbackPrompt(): void };\nflag.withFallbackPrompt();\n";
  expect(reported("RestrictedProperties.fallbackPrompt", code)).toEqual([
    "2: 'withFallbackPrompt' is restricted from being used.",
  ]);
});

it("minusOneMethods reports each method that returns -1 for nothing found", () => {
  const code = [
    "[1].findIndex(Boolean);",
    "[1].findLastIndex(Boolean);",
    "[1].indexOf(1);",
    '"a".lastIndexOf("a");',
    '"a".search("a");',
    "",
  ].join("\n");
  expect(reported("...RestrictedProperties.minusOneMethods", code)).toEqual([
    "1: 'findIndex' is restricted from being used. Property 'findIndex' is only allowed on these objects: Array, String.",
    "2: 'findLastIndex' is restricted from being used. Property 'findLastIndex' is only allowed on these objects: Array, String.",
    "3: 'indexOf' is restricted from being used. Property 'indexOf' is only allowed on these objects: Array, String.",
    "4: 'lastIndexOf' is restricted from being used. Property 'lastIndexOf' is only allowed on these objects: Array, String.",
    "5: 'search' is restricted from being used. Property 'search' is only allowed on these objects: Array, String.",
  ]);
});

it("minusOneMethods leaves them on Effect's Array and String modules, which return an Option", () => {
  const code = [
    "declare const Array: { findIndex(): void };",
    "declare const String: { indexOf(): void };",
    "Array.findIndex();",
    "String.indexOf();",
    "",
  ].join("\n");
  expect(reported("...RestrictedProperties.minusOneMethods", code)).toEqual([]);
});

it("jsonParse reports JSON.parse, and not JSON.stringify", () => {
  const code = 'JSON.parse("1");\nJSON.stringify(1);\n';
  expect(reported("RestrictedProperties.jsonParse", code)).toEqual([
    "1: 'JSON.parse' is restricted from being used.",
  ]);
});
