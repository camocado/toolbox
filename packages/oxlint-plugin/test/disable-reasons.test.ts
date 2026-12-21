import * as DisableReasons from "#src/internal/rules/disable-reasons";
import * as Tester from "./utils/tester.ts";

const filename = Tester.inPackages("app", "src", "index.ts");
const code = (comment: string) => `${comment}\nexport const x = 1;`;

const noReason = { messageId: "noReason" };

Tester.tester.run("disable-reasons", DisableReasons.rule, {
  valid: [
    // Each form, with its reason after --.
    { code: code("// oxlint-disable-next-line no-console -- it prints the report"), filename },
    { code: code("/* oxlint-disable no-console -- a CLI prints */"), filename },
    { code: code("export const y = 1; // oxlint-disable-line no-console -- it prints"), filename },
    { code: code("// eslint-disable-next-line no-console -- it prints the report"), filename },
    // A reason that wraps onto the next line.
    {
      code: code("/* oxlint-disable no-console -- a CLI prints\n   what it was asked for */"),
      filename,
    },
    // Comments that silence nothing: turning a rule back on, and ordinary text.
    { code: code("/* oxlint-enable no-console */"), filename },
    { code: code("// The oxlint-disable comments in this file say why."), filename },
  ],
  invalid: [
    {
      code: code("// oxlint-disable-next-line no-console"),
      filename,
      errors: [
        {
          message:
            "Say why the rule doesn't hold here, after --: // oxlint-disable-next-line <rule> -- <reason>",
          line: 1,
        },
      ],
    },
    { code: code("/* oxlint-disable no-console */"), filename, errors: [noReason] },
    {
      code: code("export const y = 1; // oxlint-disable-line no-console"),
      filename,
      errors: [noReason],
    },
    { code: code("// eslint-disable-next-line no-console"), filename, errors: [noReason] },
    // Every rule at once, and a separator with nothing after it.
    { code: code("/* oxlint-disable */"), filename, errors: [noReason] },
    { code: code("// oxlint-disable-next-line no-console --"), filename, errors: [noReason] },
    // Reported where the comment is.
    {
      code: `export const y = 1;\n${code("// oxlint-disable-next-line no-console")}`,
      filename,
      errors: [{ messageId: "noReason", line: 2 }],
    },
  ],
});
