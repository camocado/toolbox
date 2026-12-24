/**
 * `dep rm`, which removes a Repo dependency from a package.
 */
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as Command from "effect/cli/Command";
import * as Ask from "@camocado/clikit/Ask";
import * as Confirmation from "@camocado/clikit/Confirmation";
import * as Draft from "@camocado/clikit/Draft";
import * as DryRun from "@camocado/clikit/DryRun";
import * as Output from "@camocado/clikit/Output";
import * as PackageJson from "@camocado/clikit/repo/PackageJson";
import * as Plan from "../repo/Plan.ts";
import * as PlanTools from "../repo/PlanTools.ts";
import * as RepoDependencies from "../repo/internal/repoDependencies.ts";
import * as RepoError from "../repo/RepoError.ts";
import * as Choices from "./internal/choices.ts";
import * as Options from "./internal/options.ts";
import * as PlanOutput from "./internal/planOutput.ts";
import * as Arguments from "./internal/dep/arguments.ts";

/** What `dep rm` did. */
export const DepRmResult = Schema.Union([
  Schema.TaggedStruct("Removed", {
    ...Draft.Committed.fields,
    /** The package whose manifest changed. */
    target: Plan.PackageTarget,
    /** The dependency's name. */
    dependency: Schema.String,
    /** Every field it was removed from. */
    fields: Schema.NonEmptyArray(PackageJson.DependencyField),
  }),
  /** The target doesn't list it: nothing to remove, so nothing was asked. */
  Schema.TaggedStruct("Unchanged", {
    /** The package named as the target. */
    target: Plan.PackageTarget,
    /** The dependency's name. */
    dependency: Schema.String,
  }),
  /** Declined at the confirmation prompt: nothing was removed. */
  Schema.TaggedStruct("Aborted", {
    /** The package named as the target. */
    target: Plan.PackageTarget,
    /** The dependency's name. */
    dependency: Schema.String,
  }),
]).pipe(Schema.toTaggedUnion("_tag"));
/** What `dep rm` did. */
export type DepRmResult = typeof DepRmResult.Type;

const text = (result: DepRmResult) =>
  Effect.flatMap(PlanOutput.show, (show) => {
    const target = show.style.code(result.target.packageName);
    const dep = show.style.code(result.dependency);
    return DepRmResult.match(result, {
      Removed: (removed) =>
        PlanOutput.planText(removed, () => [
          `${show.tag("removed", "danger")} ${dep} from ${removed.fields.join(" and ")} of ${target}`,
        ]),
      Unchanged: () =>
        Effect.succeed([`${show.tag("unchanged", "info")} ${target} doesn't list ${dep}`]),
      Aborted: () => Effect.succeed([`${show.tag("aborted", "caution")} nothing removed`]),
    });
  });

/** What is left to run, then the check that finds imports of what was removed. */
const advice = DepRmResult.match({
  Removed: Effect.fnUntraced(function* (result) {
    const show = yield* PlanOutput.show;
    const check = result.dryRun
      ? []
      : [
          `${show.tag("next", "info")} run ${show.style.code("vpr check")}: ${show.style.code(result.target.packageName)} may still import ${show.style.code(result.dependency)}`,
        ];
    return [...(yield* PlanOutput.advice(result)), ...check];
  }),
  Unchanged: () => Effect.succeed([]),
  Aborted: () => Effect.succeed([]),
});

/** The `dep rm` command. */
export const rm = Command.make(
  "rm",
  {
    target: Arguments.targetArgument,
    dependency: Arguments.dependencyArgument,
    autoConfirm: Confirmation.flag,
    dryRun: DryRun.flag,
    install: Options.installFlag,
  },
  (options) =>
    Effect.gen(function* () {
      const target = yield* Arguments.chooseTarget({
        provided: options.target,
        message: "Which package loses the dependency?",
      });
      const dependency = yield* Choices.choosePackage({
        provided: options.dependency,
        param: Arguments.dependencyArgument,
        message: `Which Repo dependency of ${target}?`,
        choices: RepoDependencies.removeChoices({ target }),
        what: `Repo dependencies of ${target}`,
      });
      // Planned before asking, so a "yes" is never followed by a refusal.
      const plan = yield* PlanTools.queueAfter(Plan.removeDependency({ target, dependency }), {
        install: options.install,
        relinks: PlanTools.whenChanged,
      });
      const named = { target: plan.target, dependency: plan.dependency };
      if (plan.change._tag === "Unchanged") {
        return DepRmResult.cases.Unchanged.make(named);
      }
      const { fields } = plan.change;
      const message = `Remove ${plan.dependency} from ${fields.join(" and ")} of ${plan.target.packageName}?`;
      const confirmed = yield* Confirmation.confirm({
        question: Ask.Confirm,
        provided: options.autoConfirm,
        message,
      });
      if (!confirmed) {
        return DepRmResult.cases.Aborted.make(named);
      }
      const outcome = yield* (yield* Draft.Draft).commit;
      return DepRmResult.cases.Removed.make({ ...outcome, ...named, fields });
    }).pipe(RepoError.fromPlatformError, Output.command({ result: DepRmResult, text, advice })),
).pipe(
  DryRun.provide,
  Command.withDescription(
    "Remove a Repo dependency from a package, even one on a name no package has",
  ),
  Options.examples([
    { args: "@repo/widget @repo/core", description: "Stop depending on it, after confirming" },
    {
      args: "@repo/widget @repo/core --auto-confirm",
      description: "Without the confirmation prompt",
    },
    {
      args: "@repo/widget @repo/gone",
      description: "Remove one no package is named, as pkg check reports",
    },
    { args: "@repo/widget @repo/core --dry-run", description: "Show what would change" },
  ]),
);
