/**
 * `doctor`, every check repokit has as one run. A new check is added here too.
 */
import { Effect, Schema } from "effect";
import { Command } from "effect/cli";
import * as Check from "@camocado/clikit/Check";
import * as Draft from "@camocado/clikit/Draft";
import * as Output from "@camocado/clikit/Output";
import * as Repo from "../repo/Repo.ts";
import * as RepoError from "../repo/RepoError.ts";
import * as JsdocTypecheck from "./jsdoc/typecheck.ts";
import * as Options from "./options.ts";

/** @internal */
export const DoctorResult = Schema.Struct({
  ...Draft.Committed.fields,
  /** What `jsdoc typecheck` checked. */
  examples: JsdocTypecheck.JsdocTypecheckResult,
});
/** @internal */
export interface DoctorResult extends Schema.Schema.Type<typeof DoctorResult> {}

const text = Effect.fnUntraced(function* (result: DoctorResult) {
  return [...(yield* Draft.outputText(result)), ...(yield* JsdocTypecheck.text(result.examples))];
});

/** @internal */
export const doctor = Command.make("doctor", { fix: Check.flag }, () =>
  Effect.gen(function* () {
    const repo = yield* Repo.Repo;
    const draft = yield* Draft.Draft;
    yield* repo.check.pipe(Check.named("pkg check"));
    const examples = yield* JsdocTypecheck.checkExamples().pipe(Check.named("jsdoc typecheck"));
    // Last, so a check that can't run leaves nothing written.
    const committed = yield* draft.commit;
    return { ...committed, examples } satisfies DoctorResult;
  }).pipe(
    RepoError.draftFailed,
    Check.failOnFindings,
    Output.command({ result: DoctorResult, text }),
  ),
).pipe(
  Check.provide,
  Command.withDescription(
    "Run every check on the Repo, pkg check and jsdoc typecheck, and list everything they find. --fix writes what can be derived; the rest needs a decision",
  ),
  Options.examples([
    { args: "", description: "List what is out of place, and change nothing (CI)" },
    { args: "--fix", description: "Fix what can be derived, and list what needs a decision" },
  ]),
);
