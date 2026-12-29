import { describe, expect, it } from "@effect/vitest";
import * as CliKitError from "@camocado/clikit/CliKitError";

/**
 * CliKit's own errors are part of its contract. What each says is checked where a run prints it:
 * `CliKit.test.ts`, `Check.test.ts`, `Subprocess.test.ts` and `entryPoint.test.ts`.
 */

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
const processKilled = CliKitError.ProcessKilled.make({ command: "vp install", signal: "SIGKILL" });
const afterCommitFailed = CliKitError.AfterCommitFailed.make({
  problem: processExited.message,
  changes: [{ _tag: "Create", path: "/repo/a.txt" }],
  userRuns: ["vp install"],
  cause: processExited,
});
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
const errors = [
  CliKitError.CurrentFolderDeleted.make({}),
  missingInput,
  emptyChoices,
  processNotStarted,
  processExited,
  processKilled,
  afterCommitFailed,
  checkFailed,
];

describe("CliKit's own errors", () => {
  it.each(errors)("$_tag is recognised by isCliKitError", (error) => {
    expect(CliKitError.isCliKitError(error)).toBe(true);
  });

  it("isCliKitError rejects any other error", () => {
    expect(CliKitError.isCliKitError(new Error("no"))).toBe(false);
  });
});
