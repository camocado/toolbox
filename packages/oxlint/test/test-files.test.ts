import * as TestFiles from "#src/internal/rules/test-files";
import * as Tester from "./utils/tester.ts";

const library = Tester.inPackage({ name: "@acme/a" });
const code = "export const x = 1;";

const neither = (file: string) => ({ messageId: "neither", data: { file } });

Tester.tester.run("test-files", TestFiles.rule, {
  valid: [
    // Tests, in any folder of test/.
    { code, filename: library("test", "Draft.test.ts") },
    { code, filename: library("test", "repo", "PackageJson.test.ts") },
    { code, filename: library("test", "Button.test.tsx") },
    // Helpers, in test/utils/ at any depth.
    { code, filename: library("test", "utils", "testRepo.ts") },
    { code, filename: library("test", "utils", "fakes", "clock.ts") },
    // Data a test reads, whatever it is.
    { code, filename: library("test", "fixtures", "my-package", "src", "index.ts") },
    // Files outside test/.
    { code, filename: library("src", "Draft.ts") },
    { code, filename: library("vite.config.ts") },
    { code, filename: library("src", "test", "Draft.ts") },
    // A file outside any package.
    { code, filename: Tester.inPackage(undefined)("test", "helper.ts") },
  ],
  invalid: [
    // A test without .test.ts, which Vitest never runs.
    { code, filename: library("test", "Draft.ts"), errors: [neither("test/Draft.ts")] },
    {
      code,
      filename: library("test", "repo", "Repo.spec.ts"),
      errors: [neither("test/repo/Repo.spec.ts")],
    },
    // A helper outside test/utils/.
    { code, filename: library("test", "testRepo.ts"), errors: [neither("test/testRepo.ts")] },
    // A test/ folder is its package's, wherever the package is: here, under another's
    // test/fixtures/.
    {
      code,
      filename: Tester.inPackages("lib", "test", "helper.ts"),
      errors: [neither("test/helper.ts")],
    },
  ],
});
