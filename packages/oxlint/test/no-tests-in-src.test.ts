import * as NoTestsInSrc from "#src/internal/rules/no-tests-in-src";
import * as Tester from "./utils/tester.ts";

const library = Tester.inPackage({ name: "@acme/a" });
const code = "export const x = 1;";

const inSrc = (file: string) => ({ messageId: "inSrc", data: { file } });

Tester.tester.run("no-tests-in-src", NoTestsInSrc.rule, {
  valid: [
    // Modules, one in a folder named test/ included.
    { code, filename: library("src", "Draft.ts") },
    { code, filename: library("src", "test", "Draft.ts") },
    // Tests outside src/.
    { code, filename: library("test", "Draft.test.ts") },
    // A file outside any package.
    { code, filename: Tester.inPackage(undefined)("src", "Draft.test.ts") },
  ],
  invalid: [
    // Beside its module, or in a folder of its own.
    { code, filename: library("src", "Draft.test.ts"), errors: [inSrc("src/Draft.test.ts")] },
    { code, filename: library("src", "Button.spec.tsx"), errors: [inSrc("src/Button.spec.tsx")] },
    {
      code,
      filename: library("src", "test", "Draft.test.ts"),
      errors: [inSrc("src/test/Draft.test.ts")],
    },
  ],
});
