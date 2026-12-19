import { rule } from "#src/internal/rules/module-file-names";
import * as Tester from "./tester.ts";

const library = Tester.inPackage({ name: "@acme/library", exports: { ".": "./src/index.ts" } });
const app = Tester.inPackage({ name: "@acme/app", private: true });

const code = "export const x = 1;";
const at = (filename: string) => ({ name: filename, code, filename });

const rejects = (filename: string, message: string) => ({
  ...at(filename),
  errors: [{ message }],
});

Tester.tester.run("module-file-names", rule, {
  valid: [
    at(library("src", "Draft.ts")),
    at(library("src", "CliKit.ts")),
    at(library("src", "testing", "TestDraft.ts")),
    at(library("src", "Button.tsx")),
    // A test beside its module takes the module's name.
    at(library("src", "Draft.test.ts")),
    // Entry points and ambient declarations.
    at(library("src", "index.ts")),
    at(library("src", "testing", "index.ts")),
    at(library("src", "bin.ts")),
    at(library("src", "vite-env.d.ts")),
    at(library("src", "internal", "json.ts")),
    at(library("src", "internal", "repo", "repo-error.ts")),
    at(library("src", "testing", "internal", "run-mode.ts")),
    // Only src/ holds modules.
    at(library("test", "TestToolchain.ts")),
    at(library("vite.config.ts")),
    // Without `exports`, a package has no public modules.
    at(app("src", "main.ts")),
    at(app("src", "route-tree.ts")),
    at(app("src", "App.tsx")),
  ],
  invalid: [
    rejects(
      library("src", "run-mode.ts"),
      "run-mode.ts is a public module, so its name is PascalCase: rename it to RunMode.ts, or move it under internal/.",
    ),
    rejects(
      library("src", "testing", "draft.ts"),
      "draft.ts is a public module, so its name is PascalCase: rename it to Draft.ts, or move it under internal/.",
    ),
    rejects(
      library("src", "internal", "RepoError.ts"),
      "RepoError.ts is an internal module, so its name is kebab-case: rename it to repo-error.ts.",
    ),
    rejects(
      library("src", "internal", "repo", "runMode.ts"),
      "runMode.ts is an internal module, so its name is kebab-case: rename it to run-mode.ts.",
    ),
    rejects(
      library("src", "internal", "JSONText.tsx"),
      "JSONText.tsx is an internal module, so its name is kebab-case: rename it to json-text.tsx.",
    ),
    rejects(
      app("src", "internal", "RepoError.ts"),
      "RepoError.ts is an internal module, so its name is kebab-case: rename it to repo-error.ts.",
    ),
  ],
});
