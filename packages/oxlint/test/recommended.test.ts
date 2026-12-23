import { expect, it } from "@effect/vitest";
import * as LintRepo from "./utils/lint-repo.ts";

/** A Repo's config on `recommended`, with options of its own, as a Repo's has: they add to its. */
const CONFIG =
  'import { recommended } from "@camocado/oxlint";\nexport default { lint: { extends: [recommended], plugins: [], options: { denyWarnings: true } } };\n';

/** The files `recommended` reports for their names, in a Repo holding `files`. */
const misnamed = (files: ReadonlyArray<string>) =>
  LintRepo.lint(CONFIG, Object.fromEntries(files.map((file) => [file, "export const x = 1;\n"])))
    .filter(({ rule }) => rule === "unicorn(filename-case)")
    .map(({ file }) => file)
    .toSorted();

it("recommended names public modules in PascalCase and internal ones in camelCase", () => {
  const right = [
    "packages/lib/src/Draft.ts",
    "packages/lib/src/CliKit.ts",
    "packages/lib/src/Button.tsx",
    "packages/lib/src/Draft.test.ts",
    "packages/lib/src/testing/TestDraft.ts",
    "packages/lib/src/index.ts",
    "packages/lib/src/testing/index.ts",
    "packages/lib/src/bin.ts",
    "packages/lib/src/vite-env.d.ts",
    "packages/lib/src/internal/json.ts",
    "packages/lib/src/internal/repo/repoError.ts",
    "packages/lib/src/testing/internal/runMode.ts",
    // Only src/ holds modules.
    "packages/lib/vite.config.ts",
    // An app has no public modules.
    "apps/site/src/main.ts",
    "apps/site/src/route-tree.ts",
    "apps/site/src/App.tsx",
  ];
  const wrong = [
    "apps/site/src/internal/RepoError.ts",
    "packages/lib/src/internal/JSONText.tsx",
    "packages/lib/src/internal/RepoError.ts",
    "packages/lib/src/internal/repo/run-mode.ts",
    "packages/lib/src/run-mode.ts",
    "packages/lib/src/testing/draft.ts",
  ];
  expect(misnamed([...right, ...wrong])).toEqual(wrong.toSorted());
});

it("recommended names a test in its module's case and a helper in camelCase", () => {
  const right = [
    "packages/lib/test/Draft.test.ts",
    "packages/lib/test/repo/PackageJson.test.ts",
    "packages/lib/test/model.test.ts",
    "packages/lib/test/commands.test.ts",
    "packages/lib/test/Button.test.tsx",
    "packages/lib/test/utils/testRepo.ts",
    "packages/lib/test/utils/inMemory.ts",
    // Data a test reads is named for what it fakes.
    "packages/lib/test/fixtures/my-package/src/run-mode.ts",
    "packages/lib/test/fixtures/my-package/vite-env.d.ts",
    // An app's modules are named as it likes, so its tests are too.
    "apps/site/test/route-tree.test.ts",
  ];
  const wrong = [
    "packages/lib/test/draft-file.test.ts",
    "packages/lib/test/repo/package_json.test.ts",
    "packages/lib/test/utils/FakeClock.ts",
    "packages/lib/test/utils/test-repo.ts",
  ];
  expect(misnamed([...right, ...wrong])).toEqual(wrong.toSorted());
});

it("recommended reports a comment that turns off a rule with nothing to silence", () => {
  const problems = LintRepo.lint(CONFIG, {
    "packages/lib/src/Draft.ts":
      "// oxlint-disable-next-line camocado/test-files -- it reports nothing here\nexport const x = 1;\n",
  });
  expect(problems).toEqual([
    {
      file: "packages/lib/src/Draft.ts",
      line: 1,
      message: "Unused oxlint-disable directive (no problems were reported).",
    },
  ]);
});

/** What `recommended` reports in a Library's test holding `code`, by line and rule. */
const inLibraryTest = (code: string) =>
  LintRepo.lint(CONFIG, {
    "packages/lib/package.json": JSON.stringify({
      name: "@acme/lib",
      imports: { "#src/*": "./src/*.ts" },
      exports: { "./*": "./src/*.ts", "./internal/*": null },
    }),
    "packages/lib/test/Ask.test.ts": code,
  }).map(({ line, rule }) => ({ line, rule }));

it("recommended excuses an internal import by a comment above it, over as many lines as it takes", () => {
  const code = [
    "// oxlint-disable-next-line camocado/no-internal-imports -- a table of inputs",
    "import {",
    "  json,",
    '} from "#src/internal/json";',
    "export const x = json;",
    "",
  ].join("\n");
  expect(inLibraryTest(code)).toEqual([]);
});

it("recommended reports a public module under a comment that excuses internal ones", () => {
  const code = [
    "// oxlint-disable-next-line camocado/no-internal-imports -- a table of inputs",
    'import "#src/internal/json";',
    'import "#src/Ask";',
    "",
  ].join("\n");
  expect(inLibraryTest(code)).toEqual([{ line: 3, rule: "camocado(library-imports-by-name)" }]);
});
