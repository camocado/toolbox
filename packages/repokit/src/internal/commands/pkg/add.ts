import { Effect, Option, Schema } from "effect";
import { Command } from "effect/cli";
import * as Ask from "@camocado/clikit/Ask";
import * as Draft from "@camocado/clikit/Draft";
import * as DryRun from "@camocado/clikit/DryRun";
import * as Model from "../../repo/model.ts";
import * as Plan from "../../repo/plan.ts";
import * as Repo from "../../repo/repo.ts";
import * as RepoError from "../../repo/repo-error.ts";
import * as Output from "@camocado/clikit/Output";
import * as Workspaces from "../../repo/workspaces.ts";
import * as Compiler from "./compiler.ts";
import * as Questions from "./questions.ts";
import * as PlanOutput from "../plan-output.ts";
import * as Options from "../options.ts";

/** @internal */
export const AddResult = Schema.Struct({
  ...Draft.Committed.fields,
  ...Plan.PackageTarget.fields,
  kind: Model.NewKind,
  visibility: Model.Visibility,
});
/** @internal */
export interface AddResult extends Schema.Schema.Type<typeof AddResult> {}

/** Each kind as a person reads it. */
const kindNames = { library: "library", cli: "CLI" } satisfies Record<Model.NewKind, string>;

const text = (result: AddResult) =>
  PlanOutput.planText(result, (show) => [
    `${show.tag("created", "addition")} ${result.visibility} ${kindNames[result.kind]} ${show.style.code(result.packageName)} at ${show.path(result.packagePath)}`,
  ]);

/** @internal */
export const add = Command.make(
  "add",
  {
    name: Options.nameArgument,
    kind: Questions.kindFlag,
    visibility: Questions.visibilityFlag,
    folder: Questions.folderFlag,
    dryRun: DryRun.flag,
    install: Options.installFlag,
  },
  (options) =>
    Effect.gen(function* () {
      const repo = yield* Repo.Repo;
      const kind = yield* Questions.chooseKind(options.kind);
      const visibility = yield* Questions.chooseVisibility(options.visibility);
      // Given as a flag, it was checked before any question.
      if (Option.isNone(options.visibility) && visibility === "public") {
        yield* Compiler.requireInstalled;
      }
      const folder = yield* Questions.chooseFolder(options.folder);
      const name = yield* Model.decodeNewPackageName(
        yield* Ask.String({ ...Questions.packageName, provided: options.name }),
      );
      const plan = yield* repo.planCreate({
        kind,
        folder,
        name,
        visibility,
        install: options.install,
      });
      const outcome = yield* (yield* Draft.Draft).commit;
      return AddResult.make({
        ...outcome,
        packageName: plan.packageName,
        packagePath: plan.packagePath,
        kind,
        visibility,
      });
    }).pipe(
      RepoError.draftFailed,
      Output.command({ result: AddResult, text, advice: PlanOutput.advice }),
    ),
).pipe(
  DryRun.provide,
  Command.provideEffectDiscard((input) =>
    Option.contains(input.visibility, "public") ? Compiler.requireInstalled : Effect.void,
  ),
  Command.withDescription(
    `Create a package of one kind, its config generated and its first source and tests copied, in a folder under ${Workspaces.WHERE} a Workspace pattern reaches`,
  ),
  Options.examples([
    {
      args: "@repo/widget --kind library --visibility private",
      description: "Add a private Library",
    },
    {
      args: "@acme/widget --kind library --visibility public",
      description: "Add a Library published to npm, in the repo's public scope",
    },
    {
      args: "@repo/widget --kind cli --visibility private",
      description: "Add a CLI that runs from its source, as widget",
    },
    {
      args: "@repo/widget --kind library --visibility private --folder packages/tooling",
      description: `Choose the folder, when Workspace patterns reach several under ${Workspaces.WHERE}`,
    },
    {
      args: "@repo/widget --kind library --visibility private --dry-run",
      description: "List every file that would be written, and write nothing",
    },
  ]),
);
