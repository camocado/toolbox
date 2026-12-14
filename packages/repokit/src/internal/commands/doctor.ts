/**
 * `doctor`, every check repokit has as one run. A new check is added here too.
 */
import { Effect, Schema } from "effect";
import { Command } from "effect/cli";
import * as Check from "@camocado/clikit/Check";
import * as Draft from "@camocado/clikit/Draft";
import * as Output from "@camocado/clikit/Output";
import type * as Plan from "../repo/plan.ts";
import * as Repo from "../repo/repo.ts";
import * as RepoError from "../repo/repo-error.ts";
import * as AiDocCheck from "./ai-doc/check.ts";
import * as JsdocTypecheck from "./jsdoc/typecheck.ts";
import * as Options from "./options.ts";
import * as PlanOutput from "./plan-output.ts";

/** @internal */
export const DoctorResult = Schema.Struct({
  ...Draft.Committed.fields,
  /** What `jsdoc typecheck` checked. */
  examples: JsdocTypecheck.JsdocTypecheckResult,
  /** What `ai-doc check` checked. */
  aiDocs: AiDocCheck.AiDocCheckResult,
});
/** @internal */
export interface DoctorResult extends Schema.Schema.Type<typeof DoctorResult> {}

/** Each check, as its lines and Findings name it. */
const PKG_CHECK = "pkg check";
const JSDOC_TYPECHECK = "jsdoc typecheck";
const AI_DOC_CHECK = "ai-doc check";

/** Lines labelled with the check they came from, as `Check.named` labels its Findings. */
const from = (check: string, lines: ReadonlyArray<string>) =>
  lines.map((line) => `(${check})${line}`);

/** What each check did and covered. Only `pkg check` changes files, so the Draft's lines are its own. */
const text = Effect.fnUntraced(function* (result: DoctorResult, { packages }: Plan.Checked) {
  const { tag } = yield* PlanOutput.show;
  return [
    ...from(PKG_CHECK, [
      ...(yield* Draft.outputText(result)),
      `${tag("Checked", "info")} ${packages} package${packages === 1 ? "" : "s"}`,
    ]),
    ...from(JSDOC_TYPECHECK, yield* JsdocTypecheck.text(result.examples)),
    ...from(AI_DOC_CHECK, yield* AiDocCheck.text(result.aiDocs)),
  ];
});

/** @internal */
export const doctor = Command.make("doctor", { fix: Check.flag }, () =>
  Effect.gen(function* () {
    const repo = yield* Repo.Repo;
    const draft = yield* Draft.Draft;
    const checked = yield* repo.check.pipe(Check.named(PKG_CHECK));
    const examples = yield* JsdocTypecheck.checkExamples().pipe(Check.named(JSDOC_TYPECHECK));
    const aiDocs = yield* repo.checkAiDocs.pipe(Check.named(AI_DOC_CHECK));
    // Last, so a check that can't run leaves nothing written.
    const committed = yield* draft.commit;
    return { ...committed, examples, aiDocs, checked };
  }).pipe(
    RepoError.draftFailed,
    Check.failOnFindings,
    // `checked` is for the text alone: the Result is what `--json` prints.
    Effect.flatMap(({ checked, ...result }) =>
      Effect.succeed(result).pipe(
        Output.command({ result: DoctorResult, text: (result) => text(result, checked) }),
      ),
    ),
  ),
).pipe(
  Check.provide,
  Command.withDescription(
    "Run every check on the Repo, pkg check, jsdoc typecheck and ai-doc check, and list everything they find. --fix writes what can be derived; the rest needs a decision",
  ),
  Options.examples([
    { args: "", description: "List what is out of place, and change nothing (CI)" },
    { args: "--fix", description: "Fix what can be derived, and list what needs a decision" },
  ]),
);
