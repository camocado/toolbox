/**
 * `ai-doc area add`, which adds an area of work to the Repo.
 */
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as Argument from "effect/cli/Argument";
import * as Command from "effect/cli/Command";
import * as Flag from "effect/cli/Flag";
import * as Ask from "@camocado/clikit/Ask";
import * as Draft from "@camocado/clikit/Draft";
import * as DryRun from "@camocado/clikit/DryRun";
import * as Output from "@camocado/clikit/Output";
import * as Model from "../repo/Model.ts";
import * as Repo from "../repo/Repo.ts";
import * as RepoError from "../repo/RepoError.ts";
import * as Options from "./internal/options.ts";
import * as PlanOutput from "./internal/planOutput.ts";

/** What `ai-doc area add` did. */
export const AddAreaResult = Schema.Struct({
  ...Draft.Committed.fields,
  /** The area's name, which is its folder's. */
  areaName: Schema.String,
  /** Its folder, absolute. */
  areaPath: Schema.String,
});
/** What `ai-doc area add` did. */
export interface AddAreaResult extends Schema.Schema.Type<typeof AddAreaResult> {}

const text = (result: AddAreaResult) =>
  PlanOutput.planText(result, (show) => [
    `${show.tag("created", "addition")} area ${show.style.code(result.areaName)} at ${show.path(result.areaPath)}`,
  ]);

const nameArgument = Argument.String("name").pipe(
  Argument.withDescription(
    "The area's folder in work/, lowercase and hyphenated, e.g. client-work (prompts when omitted)",
  ),
  Argument.optional,
  Ask.ifMissing,
);

const purposeFlag = Flag.String("purpose").pipe(
  Flag.withMetavar("purpose"),
  Flag.withDescription(
    "What the area holds and when an agent should open it, for its entry in work/+router.md (prompts when omitted)",
  ),
  Flag.optional,
  Ask.ifMissing,
);

/** A prompt's check that `decode` takes the answer. */
const accepts =
  <A, E extends Error>(decode: (input: string) => Effect.Effect<A, E>) =>
  (input: string) =>
    decode(input).pipe(
      Effect.as(input),
      Effect.mapError((error) => error.message),
    );

/** The `ai-doc area add` command. */
export const add = Command.make(
  "add",
  { name: nameArgument, purpose: purposeFlag, dryRun: DryRun.flag },
  (options) =>
    Effect.gen(function* () {
      const repo = yield* Repo.Repo;
      // Looked for now, so a name that is taken is refused before the purpose is asked.
      const name = yield* Ask.String({
        provided: options.name,
        param: nameArgument,
        message: "Area name?",
        validate: accepts(Model.decodeAreaName),
      });
      const found = yield* repo.newArea(name);
      const answer = yield* Ask.String({
        provided: options.purpose,
        param: purposeFlag,
        message: "What does it hold, and when should an agent open it?",
        validate: accepts(Model.decodeAreaPurpose),
      });
      const purpose = yield* Model.decodeAreaPurpose(answer);
      yield* repo.planAddArea({ area: found, purpose });
      const outcome = yield* (yield* Draft.Draft).commit;
      return AddAreaResult.make({ ...outcome, areaName: found.name, areaPath: found.dir });
    }).pipe(RepoError.draftFailed, Output.command({ result: AddAreaResult, text })),
).pipe(
  DryRun.provide,
  Command.withDescription(
    "Add an area of work, work/<name>/, with its AI docs, inbox, outbox and temp folder, and its entry in work/+router.md",
  ),
  Options.examples([
    {
      args: 'finance --purpose "invoices and tax. Open for anything about money."',
      description: "Add an area",
    },
    {
      args: 'client-work --purpose "briefs and drafts. Open for anything a client sees." --dry-run',
      description: "Show what would be written, and write nothing",
    },
  ]),
);
