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
    // An internal import, excused on its own.
    {
      code: code("// oxlint-disable-next-line camocado/no-internal-imports -- a decoder's table"),
      filename,
    },
    // Another rule for the whole file, whose reason names this one.
    {
      code: code("/* oxlint-disable no-console -- as camocado/no-internal-imports says */"),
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
    // Every rule at once, on the next line. For the file or its own line, `vp lint` reports
    // nothing, as the comment silences this rule too; the tester obeys no comment, so can't show it.
    { code: code("// oxlint-disable-next-line"), filename, errors: [noReason] },
    // A separator with nothing after it.
    { code: code("// oxlint-disable-next-line no-console --"), filename, errors: [noReason] },
    // Internal imports for the whole file, which excuses ones not written yet, alone or in a list.
    {
      code: code("/* oxlint-disable camocado/no-internal-imports -- a decoder's table */"),
      filename,
      errors: [
        {
          message:
            "This also excuses internal imports added to the file later: give each import its own comment, // oxlint-disable-next-line camocado/no-internal-imports -- <reason>",
        },
      ],
    },
    {
      code: code("/* oxlint-disable no-console, camocado/no-internal-imports -- a table */"),
      filename,
      errors: [{ messageId: "eachImport" }],
    },
    // Without a reason, only the way to give one: following it leaves nothing to report.
    {
      code: code("/* oxlint-disable camocado/no-internal-imports */"),
      filename,
      errors: [{ messageId: "eachImport" }],
    },
    // Reported where the comment is.
    {
      code: `export const y = 1;\n${code("// oxlint-disable-next-line no-console")}`,
      filename,
      errors: [{ messageId: "noReason", line: 2 }],
    },
  ],
});
