import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { expect, it, onTestFinished } from "@effect/vitest";

const packageDir = path.join(import.meta.dirname, "..");

/** What `vp lint` reports, one problem a line, in a Repo on `recommended` holding `files`, by path. */
const lint = (files: Readonly<Record<string, string>>) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "oxlint-recommended-"));
  onTestFinished(() => fs.rmSync(dir, { recursive: true }));
  const write = (file: string, text: string) => {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), text);
  };
  write("package.json", JSON.stringify({ name: "repo", type: "module" }));
  write(
    "vite.config.ts",
    // With options of its own, as a Repo's config has: they add to recommended's.
    'import { recommended } from "@camocado/oxlint";\nexport default { lint: { extends: [recommended], plugins: [], options: { denyWarnings: true } } };\n',
  );
  for (const [file, text] of Object.entries(files)) write(file, text);
  fs.mkdirSync(path.join(dir, "node_modules", "@camocado"), { recursive: true });
  fs.symlinkSync(packageDir, path.join(dir, "node_modules", "@camocado", "oxlint"));
  fs.symlinkSync(
    fs.realpathSync(path.join(packageDir, "node_modules", "vite-plus")),
    path.join(dir, "node_modules", "vite-plus"),
  );
  const { status, stdout, stderr } = spawnSync("vp", ["lint", "-f", "unix", "packages", "apps"], {
    cwd: dir,
    encoding: "utf8",
  });
  const lines = stdout.split("\n").filter((line) => line !== "");
  const problems = lines.filter((line) => /^(?:packages|apps)\/[^:]+:\d+:\d+: /.test(line));
  // A run that failed to start prints why, wherever it prints it, and fails with no problem:
  // so every line but the problems is their count, and it fails only for them.
  expect({ status, stderr, rest: lines.filter((line) => !problems.includes(line)) }).toEqual({
    status: problems.length === 0 ? 0 : 1,
    stderr: "",
    rest:
      problems.length === 0
        ? []
        : [`${problems.length} problem${problems.length === 1 ? "" : "s"}`],
  });
  return problems;
};

/** The files `recommended` reports for their names, in a Repo holding `files`. */
const misnamed = (files: ReadonlyArray<string>) =>
  lint(Object.fromEntries(files.map((file) => [file, "export const x = 1;\n"])))
    .filter((line) => line.includes("unicorn(filename-case)"))
    .map((line) => line.replace(/^.*?((?:packages|apps)\/[^:]+):.*$/, "$1"))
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
  const problems = lint({
    "packages/lib/src/Draft.ts":
      "// oxlint-disable-next-line camocado/test-files -- it reports nothing here\nexport const x = 1;\n",
  });
  expect(problems).toEqual([
    "packages/lib/src/Draft.ts:1:1: Unused oxlint-disable directive (no problems were reported). [Error]",
  ]);
});
