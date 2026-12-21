import * as SinceTags from "#src/internal/rules/since-tags";
import * as Tester from "./utils/tester.ts";

/** A package with public modules: it has `exports`. */
const pkg = Tester.inPackage({ name: "@acme/a", exports: { "./*": "./src/*.ts" } });
const publicModule = pkg("src", "Ask.ts");
const internalModule = pkg("src", "internal", "ask.ts");
const entryPoint = pkg("src", "index.ts");
const testFile = pkg("test", "Ask.test.ts");

/** An app: no `exports`, so no public modules. */
const app = Tester.inPackage({ name: "app" })("src", "Main.ts");

/** A CLI: a `bin`, and `./package.json` its only export. */
const cli = Tester.inPackage({
  name: "@acme/cli",
  bin: { acme: "./bin.mjs" },
  exports: { "./package.json": "./package.json" },
})("src", "Main.ts");

/** An export with neither a header nor @since, which only a public module answers for. */
const UNTAGGED = `/** The answer. */\nexport const answer = 42;`;

/** A public module's header, which carries its own `@since`. */
const HEADER = `/**\n * Asking.\n *\n * @since 1.0.0\n */\n`;

const missing = (name: string) => ({ messageId: "missing", data: { name } });
const noVersion = (name: string) => ({ messageId: "noVersion", data: { name } });

Tester.tester.run("since-tags", SinceTags.rule, {
  valid: [
    // An export with @since, in a module whose header has one.
    {
      code: `${HEADER}/**\n * The answer.\n *\n * @since 1.0.0\n */\nexport const answer = 42;`,
      filename: publicModule,
    },
    // A header above an export with none between them: two doc comments, the first the header's.
    { code: `${HEADER}/** @since 1.0.0 */\nexport const answer = 42;`, filename: publicModule },
    { code: `${HEADER}import * as Draft from "./Draft.ts";\n`, filename: publicModule },
    // Files with no public module: internal modules, entry points, tests, apps and CLIs.
    { code: UNTAGGED, filename: internalModule },
    { code: UNTAGGED, filename: entryPoint },
    { code: UNTAGGED, filename: testFile },
    { code: UNTAGGED, filename: app },
    { code: UNTAGGED, filename: cli },
    // An export marked @internal, which the build strips.
    { code: `${HEADER}/** @internal */\nexport const answer = 42;`, filename: publicModule },
    // A class's members, which docgen doesn't hold to @since either.
    {
      code: `${HEADER}/** @since 1.0.0 */\nexport class Asker {\n  /** Asks. */\n  ask() {}\n}`,
      filename: publicModule,
    },
    // Overloads: each signature carries its own tag, and the implementation after them none.
    {
      code: `${HEADER}/** @since 1.0.0 */\nexport function ask(a: string): string;\n/** @since 1.0.0 */\nexport function ask(a: number): number;\nexport function ask(a: unknown) {\n  return a;\n}`,
      filename: publicModule,
    },
  ],
  invalid: [
    {
      code: `${HEADER}/** The answer. */\nexport const answer = 42;`,
      filename: publicModule,
      errors: [missing("answer")],
    },
    {
      code: `${HEADER}/** Asks. */\nexport function ask() {}`,
      filename: publicModule,
      errors: [missing("ask")],
    },
    {
      code: `${HEADER}/** An asker. */\nexport class Asker {}`,
      filename: publicModule,
      errors: [missing("Asker")],
    },
    {
      code: `${HEADER}/** A question. */\nexport interface Question {}`,
      filename: publicModule,
      errors: [missing("Question")],
    },
    {
      code: `${HEADER}/** An answer. */\nexport type Answer = string;`,
      filename: publicModule,
      errors: [missing("Answer")],
    },
    {
      code: `${HEADER}/** Questions. */\nexport namespace Questions {}`,
      filename: publicModule,
      errors: [missing("Questions")],
    },
    // An overload signature without its own tag.
    {
      code: `${HEADER}/** @since 1.0.0 */\nexport function ask(a: string): string;\n/** Asks a number. */\nexport function ask(a: number): number;\nexport function ask(a: unknown) {\n  return a;\n}`,
      filename: publicModule,
      errors: [missing("ask")],
    },
    // @internal written in prose, rather than as a tag, skips nothing.
    {
      code: `${HEADER}/** Not @internal, whatever it looks like. */\nexport const answer = 42;`,
      filename: publicModule,
      errors: [missing("answer")],
    },
    // Re-exports, by name, as a namespace and all at once, and a list of local names.
    {
      code: `${HEADER}/** Drafting. */\nexport { make, type Draft } from "./Draft.ts";`,
      filename: publicModule,
      errors: [missing("make, Draft")],
    },
    {
      code: `${HEADER}/** Drafting. */\nexport * as Draft from "./Draft.ts";`,
      filename: publicModule,
      errors: [missing("Draft")],
    },
    {
      code: `${HEADER}/** Drafting. */\nexport * from "./Draft.ts";`,
      filename: publicModule,
      errors: [missing(`export * from "./Draft.ts"`)],
    },
    {
      code: `${HEADER}const ask = () => {};\n/** Asks. */\nexport { ask };`,
      filename: publicModule,
      errors: [missing("ask")],
    },
    {
      code: `${HEADER}/** Asks. */\nexport default function () {}`,
      filename: publicModule,
      errors: [missing("default")],
    },
    // The header: above the imports, and apart from the first export's own doc comment.
    {
      code: `/** Asking. */\nimport * as Draft from "./Draft.ts";\n/** @since 1.0.0 */\nexport const draft = Draft;`,
      filename: publicModule,
      errors: [missing("The module")],
    },
    {
      code: `/** @since 1.0.0 */\nexport const answer = 42;`,
      filename: publicModule,
      errors: [missing("The module")],
    },
    // A tag with no version, on an export or the header, or with a word for one.
    {
      code: `${HEADER}/**\n * The answer.\n *\n * @since next\n */\nexport const answer = 42;`,
      filename: publicModule,
      errors: [noVersion("answer")],
    },
    {
      code: `${HEADER}/**\n * The answer.\n *\n * @since\n */\nexport const answer = 42;`,
      filename: publicModule,
      errors: [noVersion("answer")],
    },
    {
      code: `/**\n * Asking.\n *\n * @since\n */\nimport * as Draft from "./Draft.ts";\n`,
      filename: publicModule,
      errors: [noVersion("The module")],
    },
    {
      code: `// Asking.\n`,
      filename: publicModule,
      errors: [missing("The module")],
    },
  ],
});
