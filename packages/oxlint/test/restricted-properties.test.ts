import { expect, it } from "@effect/vitest";
import * as LintRepo from "./utils/lint-repo.ts";

/** What `no-restricted-properties` reports about `code`, in a module, with `options` over the module. */
const reported = (options: string, code: string) =>
  LintRepo.reportsOf({
    module: "RestrictedProperties",
    rule: "no-restricted-properties",
    options,
    file: "packages/a/src/Main.ts",
    code,
  });

/** What it reports about the method on `line` that returns -1, with `use` in its place. */
const minusOne = (line: number, method: string, use: string) => ({
  line,
  message: `'${method}' is restricted from being used. Property '${method}' is only allowed on these objects: Array, String.`,
  help: `It returns -1 for nothing found. Use Effect's ${use}, which returns an Option.`,
});

it("fallbackPrompt reports withFallbackPrompt, on whatever it is called, pointing at CliKit's Ask", () => {
  const code = "declare const flag: { withFallbackPrompt(): void };\nflag.withFallbackPrompt();\n";
  expect(reported("RestrictedProperties.fallbackPrompt", code)).toEqual([
    {
      line: 2,
      message: "'withFallbackPrompt' is restricted from being used.",
      help: "Ask for missing input from the command's handler, through Ask in @camocado/clikit.",
    },
  ]);
});

it("minusOneMethods reports each method that returns -1 for nothing found, pointing at Effect's", () => {
  const code = [
    "[1].findIndex(Boolean);",
    "[1].findLastIndex(Boolean);",
    "[1].indexOf(1);",
    '"a".lastIndexOf("a");',
    '"a".search("a");',
    "",
  ].join("\n");
  expect(reported("...RestrictedProperties.minusOneMethods", code)).toEqual([
    minusOne(1, "findIndex", "Array.findFirstIndex"),
    minusOne(2, "findLastIndex", "Array.findLastIndex"),
    minusOne(3, "indexOf", "String.indexOf or Array.findFirstIndex"),
    minusOne(4, "lastIndexOf", "String.lastIndexOf or Array.findLastIndex"),
    minusOne(5, "search", "String.search"),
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

it("jsonParse reports JSON.parse, and not JSON.stringify, pointing at Schema.fromJsonString", () => {
  const code = 'JSON.parse("1");\nJSON.stringify(1);\n';
  expect(reported("RestrictedProperties.jsonParse", code)).toEqual([
    {
      line: 1,
      message: "'JSON.parse' is restricted from being used.",
      help: "It throws, and returns any. Decode with Schema.fromJsonString, which fails as an Effect.",
    },
  ]);
});
