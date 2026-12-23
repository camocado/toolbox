import * as TaggedErrors from "#src/internal/rules/tagged-errors";
import * as Tester from "./utils/tester.ts";

const library = Tester.inPackage({ name: "@acme/a", exports: { "./*": "./src/*.ts" } });
const publicModule = library("src", "Errors.ts");
const internalModule = library("src", "internal", "errors.ts");
const testFile = library("test", "Errors.test.ts");
const testInSrc = library("src", "Errors.test.ts");

/** A CLI: it exports no modules, and its errors still take the form. */
const cli = Tester.inPackage({
  name: "@acme/tool",
  bin: { tool: "./bin/tool.mjs" },
  exports: { "./package.json": "./package.json" },
})("src", "internal", "errors.ts");

const TYPE_ID = `const TypeId = "~@acme/a/Errors";`;
/** An error as Effect's library modules declare one, as in `cli/CliError.ts`. */
const effectForm = `${TYPE_ID}
export class NotFound extends Schema.TaggedError<NotFound>(\`\${TypeId}/NotFound\`)("NotFound", {}) {
  readonly [TypeId] = TypeId;
}`;
/** An error as Effect's application examples declare one. */
const plain = `export class NotFound extends Schema.TaggedError<NotFound>()("NotFound", {}) {}`;

const identifier = { messageId: "identifier", data: { tag: "NotFound" } };
const property = { messageId: "property", data: { tag: "NotFound" } };

Tester.tester.run("tagged-errors", TaggedErrors.rule, {
  valid: [
    // Every module in src/, public, internal or a CLI's.
    { code: effectForm, filename: publicModule },
    { code: effectForm, filename: internalModule },
    { code: effectForm, filename: cli },
    // A tag however it is written.
    { code: effectForm.replace('"NotFound"', "`NotFound`"), filename: publicModule },
    { code: effectForm.replace('"NotFound"', '"NotFound" as const'), filename: publicModule },
    // A test's errors are its own.
    { code: plain, filename: testFile },
    { code: plain, filename: testInSrc },
  ],
  invalid: [
    // An error without its identifier or its type ID.
    { code: `${TYPE_ID}\n${plain}`, filename: publicModule, errors: [identifier, property] },
    { code: `${TYPE_ID}\n${plain}`, filename: internalModule, errors: [identifier, property] },
    { code: `${TYPE_ID}\n${plain}`, filename: cli, errors: [identifier, property] },
    {
      code: effectForm.replace("readonly [TypeId] = TypeId;", ""),
      filename: publicModule,
      errors: [property],
    },
    // A tag written as a template literal, or as const.
    {
      code: `${TYPE_ID}\n${plain.replace('"NotFound"', "`NotFound`")}`,
      filename: publicModule,
      errors: [identifier, property],
    },
    {
      code: `${TYPE_ID}\n${plain.replace('"NotFound"', '"NotFound" as const')}`,
      filename: publicModule,
      errors: [identifier, property],
    },
    // A type ID property that can be written to.
    {
      code: effectForm.replace("readonly [TypeId]", "[TypeId]"),
      filename: publicModule,
      errors: [property],
    },
    // An identifier that isn't the type ID and the error's own tag.
    {
      code: effectForm.replace("`${TypeId}/NotFound`", "`${TypeId}/Missing`"),
      filename: publicModule,
      errors: [identifier],
    },
    {
      code: effectForm.replace("`${TypeId}/NotFound`", '"NotFound"'),
      filename: publicModule,
      errors: [identifier],
    },
  ],
});
