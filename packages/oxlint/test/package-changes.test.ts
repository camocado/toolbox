import * as fs from "node:fs";
import * as path from "node:path";
import * as EffectIds from "#src/internal/rules/effect-ids";
import * as NoExtraneousDependencies from "#src/internal/rules/no-extraneous-dependencies";
import * as NoPrivateImports from "#src/internal/rules/no-private-imports";
import * as NoRelativePackageImports from "#src/internal/rules/no-relative-package-imports";
import * as NoRelativeSrcImports from "#src/internal/rules/no-relative-src-imports";
import * as TestFiles from "#src/internal/rules/test-files";
import { beforeAll, describe } from "@effect/vitest";
import * as Tester from "./utils/tester.ts";

/**
 * An editor lints for as long as it is open, in one process, while packages
 * change on disk. Each step here changes the files, then lints again.
 */
const step = (name: string, options: { readonly change?: () => void; readonly lint: () => void }) =>
  describe(name, () => {
    beforeAll(() => options.change?.());
    options.lint();
  });

const write = (file: string, text: string) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
};

describe("a package.json that changes", () => {
  const repo = Tester.inPackage({ name: "repo" });
  const manifest = repo("packages", "a", "package.json");
  const filename = repo("packages", "a", "src", "Ask.ts");
  const code = `import "dep";`;
  const listing = (dependencies: object) => JSON.stringify({ name: "@acme/a", dependencies });
  const reported = { code, filename, errors: [{ messageId: "unlisted" }] };
  const rule = NoExtraneousDependencies.rule;

  step("isn't there yet, so the root's holds", {
    lint: () => Tester.tester.run("dep is unlisted", rule, { valid: [], invalid: [reported] }),
  });
  step("is added, and lists the import", {
    change: () => write(manifest, listing({ dep: "1" })),
    lint: () =>
      Tester.tester.run("dep is listed", rule, { valid: [{ code, filename }], invalid: [] }),
  });
  step("no longer lists the import", {
    change: () => write(manifest, listing({})),
    lint: () => Tester.tester.run("dep is unlisted", rule, { valid: [], invalid: [reported] }),
  });
  step("is half typed", {
    change: () => write(manifest, `{ "name": "@acme/a", "dep`),
    lint: () => {
      Tester.tester.run("says nothing", rule, { valid: [{ code, filename }], invalid: [] });
      Tester.tester.run("knows no ID", EffectIds.rule, {
        valid: [{ code: `const TypeId = "~wrong";`, filename }],
        invalid: [],
      });
      Tester.tester.run("knows no path into src/", NoRelativeSrcImports.rule, {
        valid: [
          {
            code: `import "../src/Ask.ts";`,
            filename: repo("packages", "a", "test", "Ask.test.ts"),
          },
        ],
        invalid: [],
      });
      // What needs only the package's folder still holds.
      Tester.tester.run("still finds a stray file", TestFiles.rule, {
        valid: [],
        invalid: [
          {
            code,
            filename: repo("packages", "a", "test", "stray.ts"),
            errors: [{ messageId: "neither" }],
          },
        ],
      });
      Tester.tester.run("still finds the package's edge", NoRelativePackageImports.rule, {
        valid: [],
        invalid: [
          {
            code: `import "./packages/a/src/Ask.ts";`,
            filename: repo("vite.config.ts"),
            errors: [
              {
                messageId: "leavesPackage",
                data: { specifier: "./packages/a/src/Ask.ts", target: "packages/a", name: "" },
              },
            ],
          },
        ],
      });
    },
  });
  step("is repaired", {
    change: () => write(manifest, listing({})),
    lint: () => Tester.tester.run("dep is unlisted", rule, { valid: [], invalid: [reported] }),
  });
  step("is deleted, with the file still open", {
    change: () => fs.rmSync(repo("packages", "a"), { recursive: true }),
    lint: () => Tester.tester.run("the root's holds", rule, { valid: [], invalid: [reported] }),
  });
});

describe("a linked package that changes", () => {
  const tooling = { "@repo/tooling": { name: "@repo/tooling", private: true } };
  const library = Tester.inPackage(
    { name: "@acme/a", devDependencies: { "@repo/tooling": "workspace:*", loop: "1" } },
    tooling,
  );
  const code = `import * as Tooling from "@repo/tooling";`;
  const filename = library("src", "index.ts");
  const silent = { valid: [{ code, filename }], invalid: [] };

  step("is private", {
    lint: () => {
      Tester.tester.run("is left to no-private-imports", NoExtraneousDependencies.rule, silent);
      Tester.tester.run("is reported", NoPrivateImports.rule, {
        valid: [],
        invalid: [{ code, filename, errors: [{ messageId: "private" }] }],
      });
    },
  });
  step("is half typed", {
    change: () => write(library("node_modules", "@repo/tooling", "package.json"), `{ "name`),
    lint: () => {
      Tester.tester.run("gets no advice", NoExtraneousDependencies.rule, silent);
      Tester.tester.run("isn't known to be private", NoPrivateImports.rule, silent);
    },
  });
  step("is a link to itself", {
    change: () => fs.symlinkSync("loop", library("node_modules", "loop")),
    lint: () =>
      Tester.tester.run("counts as not linked", NoPrivateImports.rule, {
        valid: [{ code: `import "loop";`, filename }],
        invalid: [],
      }),
  });
});

describe("public modules that change", () => {
  const library = Tester.inLibrary();
  const spacing = {
    code: `const Spacer = Context.Service<never, string>("@acme/a/Spacing/Spacer");`,
    filename: library("src", "internal", "spacing.ts"),
  };
  const reported = { ...spacing, errors: [{ messageId: "key" }] };

  step("Ask alone is public", {
    change: () => write(library("src", "Ask.ts"), ""),
    lint: () => Tester.tester.run("no Spacing", EffectIds.rule, { valid: [], invalid: [reported] }),
  });
  step("Spacing is added", {
    change: () => write(library("src", "Spacing.ts"), ""),
    lint: () => Tester.tester.run("Spacing", EffectIds.rule, { valid: [spacing], invalid: [] }),
  });
  step("Spacing is removed", {
    change: () => fs.rmSync(library("src", "Spacing.ts")),
    lint: () => Tester.tester.run("no Spacing", EffectIds.rule, { valid: [], invalid: [reported] }),
  });
});
