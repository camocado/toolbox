import { describe, expect, it } from "@effect/vitest";
import { CliError } from "effect/cli";
import * as CliKitError from "@camocado/clikit/CliKitError";

/** CliKit's own errors are part of its contract, shaped like Effect's `CliError`s. */

const missingInput = CliKitError.MissingInput.make({
  param: "template",
  kind: "flag",
  usage: "tool add x --template <template>",
  available: ["a", "b"],
});
const emptyChoices = CliKitError.EmptyChoices.make({ what: "templates" });
const processNotStarted = CliKitError.ProcessNotStarted.make({
  command: "vp install",
  cause: new Error("ENOENT"),
});
const processExited = CliKitError.ProcessExited.make({ command: "vp install", exitCode: 1 });
const checkFailed = CliKitError.CheckFailed.make({
  findings: [
    {
      location: "a.txt",
      problem: "is wrong",
      fix: { _tag: "Automatic", lines: ["--fix rewrites it"] },
    },
  ],
  command: "tool check",
  fixCommand: "npx tool check --fix",
});
const errors = [missingInput, emptyChoices, processNotStarted, processExited, checkFailed];

describe("CliKit's own errors", () => {
  it.each(errors)("$_tag is recognised by isCliKitError", (error) => {
    expect(CliKitError.isCliKitError(error)).toBe(true);
  });

  it("isCliKitError rejects any other error", () => {
    expect(CliKitError.isCliKitError(new Error("no"))).toBe(false);
  });

  it.each(errors)("$_tag gives its message to Effect to print", (error) => {
    expect(CliError.getUserMessage(error)).toBe(error.message);
  });

  it("MissingInput names the flag, the values to choose from and the command to run", () => {
    expect(missingInput.message).toBe(
      "no prompt can be answered here, so pass --template. Available: a, b\n  tool add x --template <template>",
    );
  });

  it("EmptyChoices names what was looked for", () => {
    expect(emptyChoices.message).toBe("No templates found");
  });
});
