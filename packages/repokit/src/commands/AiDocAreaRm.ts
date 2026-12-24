/**
 * `ai-doc area rm`, which deletes an area of work.
 */
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as Argument from "effect/cli/Argument";
import * as Command from "effect/cli/Command";
import * as Ask from "@camocado/clikit/Ask";
import * as Confirmation from "@camocado/clikit/Confirmation";
import * as Draft from "@camocado/clikit/Draft";
import * as DryRun from "@camocado/clikit/DryRun";
import * as Output from "@camocado/clikit/Output";
import * as Folders from "../repo/Folders.ts";
import * as Repo from "../repo/Repo.ts";
import * as RepoError from "../repo/RepoError.ts";
import * as Options from "./internal/options.ts";
import * as PlanOutput from "./internal/planOutput.ts";

/** The area removed, or declined. */
const Target = {
  /** The area's name, which is its folder's. */
  areaName: Schema.String,
  /** Its folder, absolute. */
  areaPath: Schema.String,
};

/** What `ai-doc area rm` did. */
export const RmAreaResult = Schema.Union([
  Schema.TaggedStruct("Removed", { ...Draft.Committed.fields, ...Target }),
  /** Declined at the confirmation prompt: nothing was deleted. */
  Schema.TaggedStruct("Aborted", Target),
]).pipe(Schema.toTaggedUnion("_tag"));
/** What `ai-doc area rm` did. */
export type RmAreaResult = typeof RmAreaResult.Type;

const text = RmAreaResult.match({
  Aborted: () => PlanOutput.nothingDeleted,
  Removed: (result) =>
    PlanOutput.planText(result, (show) => [
      `${show.tag("removed", "danger")} area ${show.style.code(result.areaName)} at ${show.path(result.areaPath)}`,
    ]),
});

const nameArgument = Argument.String("name").pipe(
  Argument.withDescription("The area to delete, its folder in work/ (prompts when omitted)"),
  Argument.optional,
  Ask.ifMissing,
);

/** The `ai-doc area rm` command. */
export const rm = Command.make(
  "rm",
  { name: nameArgument, autoConfirm: Confirmation.flag, dryRun: DryRun.flag },
  (options) =>
    Effect.gen(function* () {
      const repo = yield* Repo.Repo;
      const name = yield* Ask.Select({
        provided: options.name,
        param: nameArgument,
        message: "Which area?",
        choices: repo.areas,
        what: "areas in work/",
      });
      const area = yield* repo.existingArea(name);
      const target = { areaName: area.name, areaPath: area.dir };
      // Planned before asking, so a "yes" is never followed by a refusal.
      yield* repo.planRemoveArea({ area });
      // Its inbox and temp folder are kept out of git, so what is in them can't be brought back.
      const confirmed = yield* Confirmation.confirm({
        question: Ask.ConfirmTyped,
        provided: options.autoConfirm,
        message: `Delete ${Folders.WORK}/${area.name} and everything in it, its inbox and temp folder included?`,
      });
      if (!confirmed) {
        return RmAreaResult.cases.Aborted.make(target);
      }
      return RmAreaResult.cases.Removed.make({
        ...(yield* (yield* Draft.Draft).commit),
        ...target,
      });
    }).pipe(RepoError.draftFailed, Output.command({ result: RmAreaResult, text })),
).pipe(
  DryRun.provide,
  Command.withDescription(
    "Delete an area of work, work/<name>/ and everything in it, and its entry in work/+router.md",
  ),
  Options.examples([
    { args: "finance --auto-confirm", description: "Delete without the confirmation prompt" },
    { args: "finance --dry-run", description: "Show what would be removed, and remove nothing" },
  ]),
);
