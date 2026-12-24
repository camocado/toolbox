/**
 * `dep add`, which lists one package of the Repo as a dependency of another.
 */
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as Command from "effect/cli/Command";
import * as Output from "@camocado/clikit/Output";
import * as Draft from "@camocado/clikit/Draft";
import * as DryRun from "@camocado/clikit/DryRun";
import * as Model from "../repo/Model.ts";
import * as PackageJson from "@camocado/clikit/repo/PackageJson";
import * as Plan from "../repo/Plan.ts";
import * as PlanTools from "../repo/PlanTools.ts";
import * as RepoDependencies from "../repo/internal/repoDependencies.ts";
import * as RepoError from "../repo/RepoError.ts";
import * as Choices from "./internal/choices.ts";
import * as Errors from "./Errors.ts";
import * as Options from "./internal/options.ts";
import * as PlanOutput from "./internal/planOutput.ts";
import * as Arguments from "./internal/dep/arguments.ts";

/** What `dep add` did. */
export const DepAddResult = Schema.Struct({
  ...Draft.Committed.fields,
  /** The package whose manifest changes. */
  target: Plan.PackageTarget,
  /** Whether the target is published to npm. */
  targetVisibility: Model.Visibility,
  /** The dependency's name. */
  dependency: Schema.String,
  /** Whether the dependency is published to npm. */
  dependencyVisibility: Model.Visibility,
  /** The field it is in now: the one asked for, or the target's default. */
  field: PackageJson.DependencyField,
  /** Whether the target's bundle holds it, as a public CLI's does: nobody installs it then. */
  bundled: Schema.Boolean,
  /** What changed in the target's manifest. */
  change: Plan.AddChange,
});
/** What `dep add` did. */
export interface DepAddResult extends Schema.Schema.Type<typeof DepAddResult> {}

const text = (result: DepAddResult) =>
  Effect.flatMap(PlanOutput.show, (show) => {
    const { target, dependency, field } = result;
    const dep = show.style.code(dependency);
    const of = `of ${show.style.code(target.packageName)}`;
    return Plan.AddChange.match(result.change, {
      Unchanged: () =>
        Effect.succeed([
          `${show.tag("unchanged", "info")} ${show.style.code(target.packageName)} already has ${dep} in ${field}`,
        ]),
      Added: () =>
        PlanOutput.planText(result, () => [
          `${show.tag("added", "addition")} ${dep} to ${field} ${of}`,
        ]),
      Moved: ({ from }) =>
        PlanOutput.planText(result, () => [
          `${show.tag("moved", "alteration")} ${dep} to ${field} ${of}, from ${from.join(" and ")}`,
        ]),
    });
  });

/**
 * What is left to run, then, for a private package a public one lists and
 * doesn't bundle, where it may be imported.
 */
const advice = Effect.fnUntraced(function* (result: DepAddResult) {
  const show = yield* PlanOutput.show;
  // A dry run warns as the real run would, so the warning comes before the choice is made.
  const privateInPublic =
    result.change._tag !== "Unchanged" &&
    !result.bundled &&
    result.targetVisibility === "public" &&
    result.dependencyVisibility === "private";
  const note = privateInPublic
    ? [
        `${show.tag("note", "caution")} ${show.style.code(result.dependency)} is private: import it only from tests; public code that imports it fails once installed from npm`,
      ]
    : [];
  return [...(yield* PlanOutput.advice(result)), ...note];
});

/** The field `--dev` and `--peer` choose, refusing both: with neither, the target's default. */
const fieldOf = (options: { readonly dev: boolean; readonly peer: boolean }) => {
  if (options.dev && options.peer) {
    return Effect.fail(Errors.ConflictingFlags.make({ flags: ["--dev", "--peer"] }));
  }
  const field: Plan.AddableField | undefined = options.dev
    ? "devDependencies"
    : options.peer
      ? "peerDependencies"
      : undefined;
  return Effect.succeed(field);
};

/** The `dep add` command. */
export const add = Command.make(
  "add",
  {
    target: Arguments.targetArgument,
    dependency: Arguments.dependencyArgument,
    dev: Arguments.devFlag,
    peer: Arguments.peerFlag,
    dryRun: DryRun.flag,
    install: Options.installFlag,
  },
  (options) =>
    Effect.gen(function* () {
      const field = yield* fieldOf(options);
      const target = yield* Arguments.chooseTarget({
        provided: options.target,
        message: "Which package gains the dependency?",
      });
      const dependency = yield* Choices.choosePackage({
        provided: options.dependency,
        param: Arguments.dependencyArgument,
        message: `Which package does ${target} depend on?`,
        choices: RepoDependencies.addChoices({ target, field }),
        what: `packages with exports or bin that ${target} doesn't ${field === undefined ? "already list" : `list in ${field}`}`,
      });
      const plan = yield* PlanTools.queueAfter(Plan.addDependency({ target, dependency, field }), {
        install: options.install,
        relinks: PlanTools.whenChanged,
      });
      const outcome = yield* (yield* Draft.Draft).commit;
      return DepAddResult.make({
        ...outcome,
        target: plan.target,
        targetVisibility: plan.targetVisibility,
        dependency: plan.dependency,
        dependencyVisibility: plan.dependencyVisibility,
        field: plan.field,
        bundled: plan.bundled,
        change: plan.change,
      });
    }).pipe(RepoError.fromPlatformError, Output.command({ result: DepAddResult, text, advice })),
).pipe(
  DryRun.provide,
  Command.withDescription(
    "List a package with exports or bin, never an app, as a Repo dependency of another package: in dependencies, or a public CLI's in devDependencies, since its bundle holds it. A dependency that would close a cycle is refused in any field, devDependencies included, since it stops vp run -r build",
  ),
  Options.examples([
    {
      args: "@repo/widget @repo/core",
      description: "Depend on it at run time, and build against it",
    },
    { args: "@acme/widget @repo/fixtures --dev", description: "Depend on it in tests only" },
    { args: "@acme/widget @acme/core --dry-run", description: "Show what would change" },
  ]),
);
