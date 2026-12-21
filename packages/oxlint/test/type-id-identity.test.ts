import * as TypeIdIdentity from "#src/internal/rules/type-id-identity";
import * as Tester from "./utils/tester.ts";

const filename = Tester.inPackage({ name: "@acme/a", exports: { "./*": "./src/*.ts" } })(
  "src",
  "Ask.ts",
);

const identity = (id: string) => ({ messageId: "identity", data: { id } });

Tester.tester.run("type-id-identity", TypeIdIdentity.rule, {
  valid: [
    // Identity, as in effect's Cause.ts and Chunk.ts.
    { code: "interface Asked { readonly [AskedTypeId]: typeof AskedTypeId }", filename },
    { code: "interface Effect { readonly [TypeId]: TypeId }", filename },
    { code: "class Failed { readonly [TypeId] = TypeId; }", filename },
    { code: "const asked = { [AskedTypeId]: AskedTypeId };", filename },
    // A variance struct of phantom type parameters.
    { code: "interface Chunk<A> { readonly [TypeId]: { readonly _A: Covariant<A> } }", filename },
    { code: "const proto = { [TypeId]: { _A: (a: never) => a } };", filename },
    // A computed key that isn't a type ID.
    { code: "const byKey = { [key]: value };", filename },
  ],
  invalid: [
    // Ask.Asked before #171: data under the type ID.
    {
      code: "interface Asked { readonly [AskedTypeId]: CommandToRun.AskWhen }",
      filename,
      errors: [identity("AskedTypeId")],
    },
    {
      code: "const asked = { [AskedTypeId]: when };",
      filename,
      errors: [identity("AskedTypeId")],
    },
    {
      code: 'class Failed { readonly [TypeId] = "failed"; }',
      filename,
      errors: [identity("TypeId")],
    },
    // Another type ID's identity.
    {
      code: "interface Asked { readonly [AskedTypeId]: typeof TypeId }",
      filename,
      errors: [identity("AskedTypeId")],
    },
  ],
});
