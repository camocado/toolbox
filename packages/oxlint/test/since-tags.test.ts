import * as SinceTags from "#src/internal/rules/since-tags";
import * as Tester from "./utils/tester.ts";

/** A Public Library: it has `exports`, and isn't private. */
const pkg = Tester.inPackage({
  name: "@acme/a",
  exports: { "./*": "./src/*.ts" },
  peerDependencies: { effect: "^4.0.0" },
});
const publicModule = pkg("src", "Ask.ts");
const internalModule = pkg("src", "internal", "ask.ts");
const entryPoint = pkg("src", "index.ts");
const nestedEntryPoint = pkg("src", "testing", "index.ts");
const internalEntryPoint = pkg("src", "internal", "index.ts");
const testFile = pkg("test", "Ask.test.ts");
/** Tests where none belongs, which `no-tests-in-src` reports: they are no modules. */
const testsInSrc = [pkg("src", "Ask.test.ts"), pkg("src", "index.test.ts")];

/** A Public Library that doesn't list `effect`: its versions matter to a consumer all the same. */
const plainPkg = Tester.inPackage({ name: "@acme/plain", exports: { "./*": "./src/*.ts" } });

/** A private Effect Library, which is never versioned. */
const privatePkg = Tester.inPackage({
  name: "@repo/a",
  private: true,
  exports: { "./*": "./src/*.ts" },
  peerDependencies: { effect: "^4.0.0" },
});

/** An app: no `exports`, so no public modules. */
const app = Tester.inPackage({ name: "app" })("src", "Main.ts");

/** A CLI: a `bin`, and `./package.json` its only export. */
const cli = Tester.inPackage({
  name: "@acme/cli",
  bin: { acme: "./bin.mjs" },
  exports: { "./package.json": "./package.json" },
})("src", "Main.ts");

/** A package that isn't a CLI but exports no module either, so nobody imports one. */
const closed = Tester.inClosedPackage();

/** An export with neither a header nor @since, which only a public module answers for. */
const UNTAGGED = `/** The answer. */\nexport const answer = 42;`;

/** A public module's header, which carries its own `@since`. */
const HEADER = `/**\n * Asking.\n *\n * @since 1.0.0\n */\n`;

const missing = (name: string) => ({ messageId: "missing", data: { name } });
const noVersion = (name: string) => ({ messageId: "noVersion", data: { name } });
const notMajor = (name: string, version: string) => ({
  messageId: "notMajor",
  data: { name, version },
});

Tester.tester.run("since-tags", SinceTags.rule, {
  valid: [
    // A later major version.
    {
      code: `${HEADER}/**\n * The answer.\n *\n * @since 2.0.0\n */\nexport const answer = 42;`,
      filename: publicModule,
    },
    // An export with @since, in a module whose header has one.
    {
      code: `${HEADER}/**\n * The answer.\n *\n * @since 1.0.0\n */\nexport const answer = 42;`,
      filename: publicModule,
    },
    // A header above an export with none between them: two doc comments, the first the header's.
    { code: `${HEADER}/** @since 1.0.0 */\nexport const answer = 42;`, filename: publicModule },
    { code: `${HEADER}import * as Draft from "./Draft.ts";\n`, filename: publicModule },
    // An entry point's header and namespaces, each with its own @since.
    {
      code: `${HEADER}/**\n * Drafting.\n *\n * @since 1.0.0\n */\nexport * as Draft from "./Draft.ts";`,
      filename: entryPoint,
    },
    // Files no consumer imports: internal modules and entry points, tests, apps and CLIs.
    { code: UNTAGGED, filename: internalModule },
    { code: UNTAGGED, filename: internalEntryPoint },
    { code: UNTAGGED, filename: testFile },
    ...testsInSrc.map((filename) => ({ code: UNTAGGED, filename })),
    { code: UNTAGGED, filename: app },
    { code: UNTAGGED, filename: cli },
    // A package that exports only its manifest: its modules and its index.ts.
    { code: UNTAGGED, filename: closed("src", "Ask.ts") },
    { code: UNTAGGED, filename: closed("src", "index.ts") },
    // An example in a Library's Package skill, outside src/: it ships, but nothing imports it.
    { code: UNTAGGED, filename: pkg("skills", "widget", "Widget.ts") },
    // A private Library, which never ships, so has no version to give.
    { code: UNTAGGED, filename: privatePkg("src", "Ask.ts") },
    { code: UNTAGGED, filename: privatePkg("src", "index.ts") },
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
    {
      code: `${HEADER}/** @since 1.0.0 */\nexport default function ask(a: string): string;\nexport default function ask(a: unknown) {\n  return a;\n}`,
      filename: publicModule,
    },
    // Another comment between an export and its doc comment.
    {
      code: `${HEADER}/** @since 1.0.0 */\n// oxlint-disable-next-line some/rule -- why\nexport const answer = 42;`,
      filename: publicModule,
    },
    {
      code: `${HEADER}/** @since 1.0.0 */\n/* A note. */\nexport default 42;`,
      filename: publicModule,
    },
    { code: `${HEADER}import fs = require("node:fs");`, filename: publicModule },
    // A header, then a blank line, then a declaration that isn't exported.
    { code: `${HEADER}\nconst answer = 42;`, filename: publicModule },
  ],
  invalid: [
    // A Library that isn't Effect code, its public modules and entry points alike.
    {
      code: UNTAGGED,
      filename: plainPkg("src", "Ask.ts"),
      errors: [missing("The module"), missing("answer")],
    },
    {
      code: UNTAGGED,
      filename: plainPkg("src", "index.ts"),
      errors: [missing("The module"), missing("answer")],
    },
    // A public module whose name isn't PascalCase, as this package's own aren't.
    {
      code: UNTAGGED,
      filename: plainPkg("src", "restricted-imports.ts"),
      errors: [missing("The module"), missing("answer")],
    },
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
      code: `${HEADER}\nconst ask = () => {};\n/** Asks. */\nexport { ask };`,
      filename: publicModule,
      errors: [missing("ask")],
    },
    {
      code: `${HEADER}/** Asks. */\nexport default function () {}`,
      filename: publicModule,
      errors: [missing("default")],
    },
    // A Library's entry points, at its root or in a folder, as its public modules are.
    {
      code: `/** Drafting. */\nexport * as Draft from "./Draft.ts";`,
      filename: entryPoint,
      errors: [missing("The module"), missing("Draft")],
    },
    {
      code: `${HEADER}/** Test support. */\nexport * as TestDraft from "./TestDraft.ts";`,
      filename: nestedEntryPoint,
      errors: [missing("TestDraft")],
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
    // A doc comment touching a declaration that isn't exported is that declaration's, not a header.
    {
      code: `/** @since 1.0.0 */\nconst answer = 42;\n/** @since 1.0.0 */\nexport { answer };`,
      filename: publicModule,
      errors: [{ messageId: "touching" }],
    },
    {
      code: `/** @since 1.0.0 */\n// A note.\ninterface Question {}`,
      filename: publicModule,
      errors: [{ messageId: "touching" }],
    },
    // One default export is overloaded, and an interface shares its name.
    {
      code: `${HEADER}/** @since 1.0.0 */\nexport default function ask(a: string): string;\nexport default function ask(a: unknown) {\n  return a as string;\n}\nexport default interface Ask {}`,
      filename: publicModule,
      errors: [missing("default")],
    },
    // A comment below a doc comment with no tag hides nothing.
    {
      code: `${HEADER}/** The answer. */\n// A note.\nexport const answer = 42;`,
      filename: publicModule,
      errors: [missing("answer")],
    },
    // A default overload's signature without its own tag.
    {
      code: `${HEADER}/** Asks. */\nexport default function ask(a: string): string;\nexport default function ask(a: unknown) {\n  return a;\n}`,
      filename: publicModule,
      errors: [missing("default")],
    },
    // A minor or patch version: @since names the major version an export came in.
    {
      code: `${HEADER}/**\n * The answer.\n *\n * @since 1.2.0\n */\nexport const answer = 42;`,
      filename: publicModule,
      errors: [notMajor("answer", "1.2.0")],
    },
    {
      code: `/**\n * Asking.\n *\n * @since 2.0.1\n */\nimport * as Draft from "./Draft.ts";\n`,
      filename: publicModule,
      errors: [notMajor("The module", "2.0.1")],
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
