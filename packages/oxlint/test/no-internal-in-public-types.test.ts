import * as NoInternalInPublicTypes from "#src/internal/rules/no-internal-in-public-types";
import * as Tester from "./utils/tester.ts";

/** A package with public modules: it has `exports`. */
const pkg = Tester.inPackage({ name: "@acme/a", exports: { "./*": "./src/*.ts" } });
const publicModule = pkg("src", "Ask.ts");
const nestedPublic = pkg("src", "cli", "Prompt.ts");
const internalModule = pkg("src", "internal", "ask.ts");
const testFile = pkg("test", "Ask.test.ts");

/** An app: no `exports`, so no public modules. */
const app = Tester.inPackage({ name: "app" })("src", "Main.ts");

const NAMESPACE = `import * as CommandToRun from "./internal/command-to-run.ts";`;
const NAMED = `import type { AskWhen } from "./internal/command-to-run.ts";`;

const names = (name: string) => ({ messageId: "internal", data: { name } });

Tester.tester.run("no-internal-in-public-types", NoInternalInPublicTypes.rule, {
  valid: [
    // A value from an internal module, typed by inference, which the release check covers.
    { code: `${NAMESPACE}\nexport const asked = CommandToRun.make();`, filename: publicModule },
    // Inside a function's body, where no type reaches the declarations.
    {
      code: `${NAMED}\nexport const ask = () => {\n  const when: AskWhen = "ifMissing";\n  return when;\n};`,
      filename: publicModule,
    },
    // A declaration the module doesn't export.
    { code: `${NAMED}\nconst marked = (when: AskWhen) => when;`, filename: publicModule },
    // Types from public modules.
    {
      code: `import * as Draft from "./Draft.ts";\nexport interface Asked { readonly draft: Draft.Draft }`,
      filename: publicModule,
    },
    // Internal modules, tests and apps have no public declarations.
    { code: `${NAMED}\nexport const marked = (when: AskWhen) => when;`, filename: internalModule },
    { code: `${NAMED}\nexport type When = AskWhen;`, filename: testFile },
    { code: `${NAMED}\nexport type When = AskWhen;`, filename: app },
  ],
  invalid: [
    // Ask.Asked, as #170 found it.
    {
      code: `${NAMESPACE}\nexport interface Asked {\n  readonly marker: CommandToRun.AskWhen;\n}`,
      filename: publicModule,
      errors: [names("CommandToRun.AskWhen")],
    },
    // Parameters and return types, of a function or of one a value holds.
    {
      code: `${NAMED}\nexport function ask(when: AskWhen): AskWhen {\n  return when;\n}`,
      filename: publicModule,
      errors: [names("AskWhen"), names("AskWhen")],
    },
    {
      code: `${NAMED}\nexport const ask = (when: AskWhen) => when;`,
      filename: publicModule,
      errors: [names("AskWhen")],
    },
    {
      code: `${NAMED}\nexport default function ask(when: AskWhen) {\n  return when;\n}`,
      filename: publicModule,
      errors: [names("AskWhen")],
    },
    // Type aliases, annotated values and typeof.
    {
      code: `${NAMED}\nexport type When = AskWhen | undefined;`,
      filename: publicModule,
      errors: [names("AskWhen")],
    },
    {
      code: `${NAMED}\nexport const when: AskWhen = "ifMissing";`,
      filename: publicModule,
      errors: [names("AskWhen")],
    },
    {
      code: `${NAMESPACE}\nexport type Make = typeof CommandToRun.make;`,
      filename: publicModule,
      errors: [names("CommandToRun.make")],
    },
    // What a declaration extends or implements.
    {
      code: `${NAMESPACE}\nexport interface Asked extends CommandToRun.Marked {}`,
      filename: publicModule,
      errors: [names("CommandToRun.Marked")],
    },
    {
      code: `${NAMESPACE}\nexport class Asked implements CommandToRun.Marked {}`,
      filename: publicModule,
      errors: [names("CommandToRun.Marked")],
    },
    {
      code: `${NAMESPACE}\nexport class Asked extends CommandToRun.Base {}`,
      filename: publicModule,
      errors: [names("CommandToRun.Base")],
    },
    // A public module in a folder, reaching up into internal/.
    {
      code: `import type { AskWhen } from "../internal/command-to-run.ts";\nexport type When = AskWhen;`,
      filename: nestedPublic,
      errors: [names("AskWhen")],
    },
  ],
});
