import * as fs from "node:fs";
import * as path from "node:path";
import * as EffectIds from "#src/internal/rules/effect-ids";
import * as Tester from "./utils/tester.ts";

/** A package's files on disk, since the rule reads which public modules it has. */
const withFiles = (
  at: (...segments: ReadonlyArray<string>) => string,
  files: ReadonlyArray<string>,
) => {
  for (const file of files) {
    fs.mkdirSync(path.dirname(at(file)), { recursive: true });
    fs.writeFileSync(at(file), "");
  }
  return at;
};

/** A Library with public modules Ask, Spacing and cli/Prompt, and an internal one. */
const library = withFiles(Tester.inPackage({ name: "@acme/a", exports: { "./*": "./src/*.ts" } }), [
  "src/Ask.ts",
  "src/Spacing.ts",
  "src/cli/Prompt.ts",
  "src/internal/spacing.ts",
]);
const ask = library("src", "Ask.ts");
const prompt = library("src", "cli", "Prompt.ts");
const internal = library("src", "internal", "spacing.ts");
const testFile = library("test", "Ask.test.ts");
const testInSrc = library("src", "Ask.test.ts");

/** A CLI: it exports no modules, so each names its own namespace. */
const cli = withFiles(
  Tester.inPackage({
    name: "@acme/tool",
    bin: { tool: "./bin/tool.mjs" },
    exports: { "./package.json": "./package.json" },
  }),
  ["src/internal/repo/members.ts", "src/repo/Members.ts"],
);
const cliInternal = cli("src", "internal", "repo", "members.ts");
const cliPublic = cli("src", "repo", "Members.ts");

/** A package that isn't a CLI but exports no module either. */
const closed = withFiles(Tester.inClosedPackage(), ["src/repo/Members.ts"])(
  "src",
  "repo",
  "Members.ts",
);

const key = (id: string, expected: string) => ({ messageId: "key", data: { id, expected } });
const typeId = (id: string, expected: string) => ({ messageId: "typeId", data: { id, expected } });

Tester.tester.run("effect-ids", EffectIds.rule, {
  valid: [
    // A public module's own type IDs and keys, as effect's are: "~effect/cli/CliError".
    { code: 'const TypeId = "~@acme/a/Ask";', filename: ask },
    { code: 'const AskedTypeId: "~@acme/a/Ask/Asked" = "~@acme/a/Ask/Asked";', filename: ask },
    { code: 'class Ask extends Context.Service<Ask, Service>()("@acme/a/Ask") {}', filename: ask },
    {
      code: 'class Tree extends Context.Service<Tree, Root>()("@acme/a/Ask/CommandTree") {}',
      filename: ask,
    },
    { code: 'const TypeId = "~@acme/a/cli/Prompt";', filename: prompt },
    // An ID however it is written, and one with a part the rule can't read.
    { code: 'const TypeId = "~@acme/a/Ask" as const;', filename: ask },
    { code: "const TypeId = `~@acme/a/Ask`;", filename: ask },
    { code: "const Ask = Context.Service<Ask>(`@acme/a/Ask`);", filename: ask },
    { code: "const TypeId = `~${NAME}/Ask`;", filename: ask },
    // An internal module's keys, named for the public module they serve.
    {
      code: 'const AskWhen = Context.Service<never, string>("@acme/a/Ask/AskWhen");',
      filename: internal,
    },
    {
      code: 'const Spacer = Context.Reference<Spacer>("@acme/a/Spacing/Spacer", { defaultValue });',
      filename: internal,
    },
    // A CLI's module names its own namespace, public or internal.
    { code: 'const TypeId = "~@acme/tool/Members";', filename: cliPublic },
    {
      code: 'class Members extends Context.Service<Members, Service>()("@acme/tool/Members") {}',
      filename: cliInternal,
    },
    // So does a module of any package that exports only its manifest.
    { code: 'const TypeId = "~@acme/closed/Members";', filename: closed },
    // Tests are left alone.
    {
      code: 'class EnvVar extends Context.Service<EnvVar, string>()("app/EnvVar") {}',
      filename: testFile,
    },
    {
      code: 'class EnvVar extends Context.Service<EnvVar, string>()("app/EnvVar") {}',
      filename: testInSrc,
    },
  ],
  invalid: [
    {
      code: 'class Ask extends Context.Service<Ask, Service>()("@acme/a/Asks") {}',
      filename: ask,
      errors: [key("@acme/a/Asks", "@acme/a/Ask")],
    },
    {
      code: 'const TypeId = "~@acme/a/Spacing";',
      filename: ask,
      errors: [typeId("~@acme/a/Spacing", "~@acme/a/Ask")],
    },
    {
      code: 'const TypeId = "@acme/a/Ask";',
      filename: ask,
      errors: [typeId("@acme/a/Ask", "~@acme/a/Ask")],
    },
    // An ID written as const, or as a template literal.
    {
      code: 'const TypeId = "~wrong" as const;',
      filename: ask,
      errors: [typeId("~wrong", "~@acme/a/Ask")],
    },
    {
      code: "const TypeId = `~wrong`;",
      filename: ask,
      errors: [typeId("~wrong", "~@acme/a/Ask")],
    },
    {
      code: "const Ask = Context.Service<Ask>(`wrong`);",
      filename: ask,
      errors: [key("wrong", "@acme/a/Ask")],
    },
    // An internal module's key, named for its file, or for no public module.
    {
      code: 'const Spacer = Context.Reference<Spacer>("@acme/a/internal/Spacer", { defaultValue });',
      filename: internal,
      errors: [key("@acme/a/internal/Spacer", "@acme/a/<Ask|Spacing|cli/Prompt>")],
    },
    {
      code: 'const Watch = Context.Service<never, string>("@acme/a/Watch");',
      filename: internal,
      errors: [key("@acme/a/Watch", "@acme/a/<Ask|Spacing|cli/Prompt>")],
    },
    {
      code: 'class Members extends Context.Service<Members, Service>()("@acme/tool/internal/repo/Members") {}',
      filename: cliInternal,
      errors: [key("@acme/tool/internal/repo/Members", "@acme/tool/Members")],
    },
    {
      code: 'const TypeId = "~@acme/closed/repo/Members";',
      filename: closed,
      errors: [typeId("~@acme/closed/repo/Members", "~@acme/closed/Members")],
    },
  ],
});
