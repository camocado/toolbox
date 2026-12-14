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
import { aiDoc } from "./ai-doc.ts";
import * as AiDocCheck from "./ai-doc/check.ts";
import { jsdoc } from "./jsdoc.ts";
import * as JsdocCheck from "./jsdoc/check.ts";
import * as Options from "./options.ts";
import { pkg } from "./pkg.ts";
import * as PkgCheck from "./pkg/check.ts";
import * as Passed from "./passed.ts";

/** @internal */
export const DoctorResult = Schema.Struct({
  ...Draft.Committed.fields,
  /** What `jsdoc check` checked. */
  examples: JsdocCheck.JsdocCheckResult,
  /** What `ai-doc check` checked. */
  aiDocs: AiDocCheck.AiDocCheckResult,
});
/** @internal */
export interface DoctorResult extends Schema.Schema.Type<typeof DoctorResult> {}

/** A check as a person runs it, such as `pkg check`: a command knows its own name, but not its group's. */
const nameOf = (group: Command.Command.Any, check: Command.Command.Any) =>
  `${group.name} ${check.name}`;

/** Lines labelled with the check they came from, as `Check.named` labels its Findings. */
const from = (check: string, lines: ReadonlyArray<string>) =>
  lines.map((line) => `(${check})${line}`);

/** What each check did and covered. Only `pkg check` changes files, so the Draft's lines are its own. */
const text = Effect.fnUntraced(function* (result: DoctorResult, { packages }: Plan.Checked) {
  return [
    ...from(nameOf(pkg, PkgCheck.check), [
      ...(yield* Draft.outputText(result)),
      yield* Passed.line({
        count: packages,
        none: "No packages to check",
        one: "1 package is set up correctly in package.json and tsconfig.build.json",
        many: `All ${packages} packages are set up correctly in package.json and tsconfig.build.json`,
      }),
    ]),
    ...from(nameOf(jsdoc, JsdocCheck.check), yield* JsdocCheck.text(result.examples)),
    ...from(nameOf(aiDoc, AiDocCheck.check), yield* AiDocCheck.text(result.aiDocs)),
  ];
});

/** @internal */
export const doctor = Command.make("doctor", { fix: Check.flag }, () =>
  Effect.gen(function* () {
    const repo = yield* Repo.Repo;
    const draft = yield* Draft.Draft;
    const checked = yield* repo.check.pipe(Check.named(nameOf(pkg, PkgCheck.check)));
    const examples = yield* JsdocCheck.checkExamples().pipe(
      Check.named(nameOf(jsdoc, JsdocCheck.check)),
    );
    const aiDocs = yield* repo.checkAiDocs.pipe(Check.named(nameOf(aiDoc, AiDocCheck.check)));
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
    "Run every check on the Repo, and list everything they find under the command that finds it alone. --fix writes what can be derived; the rest needs a decision",
  ),
  Options.examples([
    { args: "", description: "List what is out of place, and change nothing (CI)" },
    { args: "--fix", description: "Fix what can be derived, and list what needs a decision" },
  ]),
);
