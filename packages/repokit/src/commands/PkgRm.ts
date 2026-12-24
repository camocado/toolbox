/**
 * `pkg rm`, which deletes a package.
 */
import * as Effect from "effect/Effect";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as Command from "effect/cli/Command";
import * as Ask from "@camocado/clikit/Ask";
import * as Confirmation from "@camocado/clikit/Confirmation";
import * as Draft from "@camocado/clikit/Draft";
import * as DryRun from "@camocado/clikit/DryRun";
import * as Members from "../repo/Members.ts";
import * as Packages from "../repo/Packages.ts";
import * as Plan from "../repo/Plan.ts";
import * as PlanTools from "../repo/PlanTools.ts";
import * as RepoError from "../repo/RepoError.ts";
import * as Output from "@camocado/clikit/Output";
import * as PlanOutput from "./internal/planOutput.ts";
import * as Choices from "./internal/choices.ts";
import * as Options from "./internal/options.ts";

/** What `pkg rm` did. */
export const RmResult = Schema.Union([
  Schema.TaggedStruct("Removed", {
    ...Draft.Committed.fields,
    ...Plan.PackageTarget.fields,
    /** A public package may also be on npm, which removing it here leaves untouched. */
    wasPublic: Schema.Boolean,
    /** Whether the root listed it, so it ran by name, and no longer does. */
    unlinked: Schema.Boolean,
  }),
  /** Declined at the confirmation prompt: nothing was deleted. */
  Schema.TaggedStruct("Aborted", Plan.PackageTarget.fields),
]).pipe(Schema.toTaggedUnion("_tag"));
/** What `pkg rm` did. */
export type RmResult = typeof RmResult.Type;

const text = RmResult.match({
  Aborted: () => PlanOutput.nothingDeleted,
  Removed: (result) =>
    PlanOutput.planText(result, (show) => [
      `${show.tag("removed", "danger")} ${show.style.code(result.packageName)} at ${show.path(result.packagePath)}${result.unlinked ? ", and from the root's devDependencies" : ""}`,
    ]),
});

/** What is left to run, then, for a removed public package, that npm is untouched. */
const advice = RmResult.match({
  Aborted: () => Effect.succeed([]),
  Removed: Effect.fnUntraced(function* (result) {
    const show = yield* PlanOutput.show;
    const npm =
      result.wasPublic && !result.dryRun
        ? [
            `${show.tag("note", "caution")} any release already on npm is untouched; deprecate it there if needed`,
          ]
        : [];
    return [...(yield* PlanOutput.advice(result)), ...npm];
  }),
});

/** The `pkg rm` command. */
export const rm = Command.make(
  "rm",
  {
    name: Options.nameArgument,
    autoConfirm: Confirmation.flag,
    dryRun: DryRun.flag,
    install: Options.installFlag,
  },
  (options) =>
    Effect.gen(function* () {
      const { root } = yield* Members.Members;
      const draft = yield* Draft.Draft;
      const path = yield* Path.Path;
      const name = yield* Choices.choosePackage({
        provided: options.name,
        param: Options.nameArgument,
        message: "Which package?",
        choices: Packages.managedPackages,
        what: Choices.managed("removable packages"),
      });

      // Planned before asking, so a "yes" is never followed by a refusal.
      const plan = yield* PlanTools.queueAfter(Plan.remove({ name }), {
        install: options.install,
        relinks: PlanTools.always,
      }).pipe(Choices.listingAvailable(Packages.managedPackages));
      const target = { packageName: plan.packageName, packagePath: plan.packagePath };
      const message = `Delete ${plan.packageName} (${path.relative(root, plan.packagePath)})${plan.unlinked ? " and its entry in the root's devDependencies" : ""}?`;
      const confirmed = yield* Confirmation.confirm({
        question: Ask.Confirm,
        provided: options.autoConfirm,
        message,
      });
      if (!confirmed) {
        return RmResult.cases.Aborted.make(target);
      }
      const outcome = yield* draft.commit;
      return RmResult.cases.Removed.make({
        ...outcome,
        ...target,
        wasPublic: plan.wasPublic,
        unlinked: plan.unlinked,
      });
    }).pipe(RepoError.fromPlatformError, Output.command({ result: RmResult, text, advice })),
).pipe(
  DryRun.provide,
  Command.withDescription("Delete a package that nothing depends on"),
  Options.examples([
    { args: "@repo/widget --auto-confirm", description: "Delete without the confirmation prompt" },
    {
      args: "@repo/widget --dry-run",
      description: "Show what would be removed, and remove nothing",
    },
  ]),
);
