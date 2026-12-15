import { Effect, Schema } from "effect";
import { Command, Flag } from "effect/cli";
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
  visibility: Model.Visibility,
  /** The template's directory. */
  template: Schema.String,
});
/** @internal */
export interface AddResult extends Schema.Schema.Type<typeof AddResult> {}

const text = (result: AddResult) =>
  PlanOutput.planText(result, (show) => [
    `${show.tag("created", "addition")} ${result.visibility} package ${show.style.code(result.packageName)} at ${show.path(result.packagePath)} from the template -> ${show.path(result.template)}`,
  ]);

const templateFlag = Flag.String("template").pipe(
  Flag.withDescription("Template name (prompts when omitted)"),
  Flag.optional,
  Ask.ifMissing,
);

/** @internal */
export const add = Command.make(
  "add",
  {
    name: Options.nameArgument,
    template: templateFlag,
    folder: Questions.folderFlag,
    visibility: Flag.Literals("visibility", ["public", "private"]).pipe(
      Flag.withDescription(
        "public: published to npm, in the repo's public scope; private: used only inside the repo (the default)",
      ),
      Flag.withDefault("private"),
    ),
    dryRun: DryRun.flag,
    install: Options.installFlag,
  },
  (options) =>
    Effect.gen(function* () {
      const repo = yield* Repo.Repo;
      // Before any question: a public package's build script runs the compiler.
      if (options.visibility === "public") {
        yield* Compiler.requireInstalled;
      }
      const templateName = yield* Ask.Select({
        provided: options.template,
        param: templateFlag,
        message: "Which template?",
        choices: repo.templates,
        what: "templates",
      });
      // Load it now, so an unknown template is refused before the other prompts.
      const template = yield* repo.template(templateName);
      const folder = yield* Questions.chooseFolder(options.folder);
      const name = yield* Model.decodeNewPackageName(
        yield* Ask.String({ ...Questions.packageName, provided: options.name }),
      );
      const { visibility } = options;
      const plan = yield* repo.planCreate({
        template,
        folder,
        name,
        visibility,
        install: options.install,
      });
      const outcome = yield* (yield* Draft.Draft).commit;
      return {
        ...outcome,
        packageName: plan.packageName,
        packagePath: plan.packagePath,
        visibility,
        template: template.dir,
      } satisfies AddResult;
    }).pipe(
      RepoError.draftFailed,
      Output.command({ result: AddResult, text, advice: PlanOutput.advice }),
    ),
).pipe(
  DryRun.provide,
  Command.withDescription(
    `Stub a new package from a template, in a folder under ${Workspaces.WHERE} a Workspace pattern reaches`,
  ),
  Options.examples([
    {
      args: "@repo/widget --template pkg-effect",
      description: "Add a private package",
    },
    {
      args: "@acme/widget --template pkg-effect --visibility public",
      description: "Add a package published to npm, in the repo's public scope",
    },
    {
      args: "@repo/widget --template pkg-effect --folder packages/tooling",
      description: `Choose the folder, when Workspace patterns reach several under ${Workspaces.WHERE}`,
    },
    {
      args: "@repo/widget --template pkg-effect --dry-run",
      description: "Show what would be written, and write nothing",
    },
  ]),
);
