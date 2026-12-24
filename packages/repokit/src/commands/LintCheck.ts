/**
 * `lint check`, which checks the comments that turn lint rules off.
 */
import * as Array from "effect/Array";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as Command from "effect/cli/Command";
import * as Check from "@camocado/clikit/Check";
import * as Output from "@camocado/clikit/Output";
import * as Repo from "../repo/Repo.ts";
import * as RepoError from "../repo/RepoError.ts";
import * as Skills from "../repo/Skills.ts";
import * as Options from "./internal/options.ts";
import * as Passed from "./internal/passed.ts";

/** What `lint check` read. */
export const LintCheckResult = Schema.Struct({
  /** How many source files were checked. */
  checked: Schema.Int,
});
/** What `lint check` read. */
export interface LintCheckResult extends Schema.Schema.Type<typeof LintCheckResult> {}

/** What holds when `lint check` finds nothing. */
export const text = ({ checked }: LintCheckResult) =>
  Effect.map(
    Passed.line({
      count: checked,
      none: "No source files to check",
      one: "1 source file names each lint rule it turns off",
      many: `All ${checked} source files name each lint rule they turn off`,
    }),
    Array.of,
  );

/** The `lint check` command. */
export const check = Command.make("check", {}, () =>
  Effect.flatMap(Repo.Repo, (repo) => repo.checkDisableComments).pipe(
    RepoError.draftFailed,
    Check.failOnFindings,
    Effect.map((checked) => LintCheckResult.make(checked)),
    Output.command({ result: LintCheckResult, text }),
  ),
).pipe(
  Command.withDescription(
    `Check that each oxlint-disable or eslint-disable comment names the rules it turns off, and that none names camocado/disable-reasons: lint can't report either, since the comment silences it. Covers every JavaScript and TypeScript file git doesn't ignore but those in ${Skills.WHERE}; runs no linter, and changes nothing`,
  ),
  Options.examples([
    { args: "", description: "Exit 1 listing each comment that turns off too much" },
    {
      args: "--json",
      description: "How many files were checked, as JSON; failures still go to stderr",
    },
  ]),
);
