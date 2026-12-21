import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { expect, it, onTestFinished } from "@effect/vitest";

const packageDir = path.join(import.meta.dirname, "..");

/** The files `recommended` reports for their names, in a Repo holding `files`. */
const misnamed = (files: ReadonlyArray<string>) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "oxlint-recommended-"));
  onTestFinished(() => fs.rmSync(dir, { recursive: true }));
  const write = (file: string, text: string) => {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), text);
  };
  write("package.json", JSON.stringify({ name: "repo", type: "module" }));
  write(
    "vite.config.ts",
    'import { recommended } from "@camocado/oxlint";\nexport default { lint: { extends: [recommended], plugins: [] } };\n',
  );
  for (const file of files) write(file, "export const x = 1;\n");
  fs.mkdirSync(path.join(dir, "node_modules", "@camocado"), { recursive: true });
  fs.symlinkSync(packageDir, path.join(dir, "node_modules", "@camocado", "oxlint"));
  fs.symlinkSync(
    fs.realpathSync(path.join(packageDir, "node_modules", "vite-plus")),
    path.join(dir, "node_modules", "vite-plus"),
  );
  const { stdout, stderr } = spawnSync("vp", ["lint", "-f", "unix", "packages", "apps"], {
    cwd: dir,
    encoding: "utf8",
  });
  // The summary shows the lint ran: without it, a run that failed to start would report nothing.
  expect(stdout + stderr).toMatch(/\d+ problems?/);
  return stdout
    .split("\n")
    .filter((line) => line.includes("unicorn(filename-case)"))
    .map((line) => line.replace(/^.*?((?:packages|apps)\/[^:]+):.*$/, "$1"))
    .toSorted();
};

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
