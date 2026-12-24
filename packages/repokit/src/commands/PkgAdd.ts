/**
 * `pkg add`, which creates a package.
 */
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as Command from "effect/cli/Command";
import * as Draft from "@camocado/clikit/Draft";
import * as DryRun from "@camocado/clikit/DryRun";
import * as BuildConfig from "../repo/internal/buildConfig.ts";
import * as CliBuild from "../repo/internal/cliBuild.ts";
import * as Members from "../repo/Members.ts";
import * as Model from "../repo/Model.ts";
import * as Packages from "../repo/Packages.ts";
import * as Plan from "../repo/Plan.ts";
import * as PlanTools from "../repo/PlanTools.ts";
import * as RepoError from "../repo/RepoError.ts";
import * as Templates from "../repo/Templates.ts";
import * as Output from "@camocado/clikit/Output";
import * as Workspaces from "../repo/Workspaces.ts";
import * as Compiler from "./internal/pkg/compiler.ts";
import * as Questions from "./internal/pkg/questions.ts";
import * as PlanOutput from "./internal/planOutput.ts";
import { LinkWithoutCli } from "./Errors.ts";
import * as Options from "./internal/options.ts";

/** What `pkg add` did. */
export const AddResult = Schema.Struct({
  ...Draft.Committed.fields,
  ...Plan.PackageTarget.fields,
  /** What it was made as. */
  kind: Model.NewKind,
  /** Whether it is published to npm. */
  visibility: Model.Visibility,
  /** Whether the root lists it, so it runs by name: never a Library. */
  linked: Schema.Boolean,
});
/** What `pkg add` did. */
export interface AddResult extends Schema.Schema.Type<typeof AddResult> {}

/** Each kind as a person reads it. */
const kindNames = { library: "library", cli: "CLI" } satisfies Record<Model.NewKind, string>;

const text = (result: AddResult) =>
  PlanOutput.planText(result, (show) => [
    `${show.tag("created", "addition")} ${result.visibility} ${kindNames[result.kind]} ${show.style.code(result.packageName)} at ${show.path(result.packagePath)}`,
  ]);

/**
 * How to run a new CLI: by its name when the root lists it, and otherwise by
 * its path, with what would let it run by name.
 */
const howToRun = Effect.fnUntraced(function* (result: AddResult) {
  const { style, tag } = yield* PlanOutput.show;
  const { root } = yield* Members.Members;
  const path = yield* Path.Path;
  const folder = BuildConfig.toPosix({ path, relative: path.relative(root, result.packagePath) });
  const command = Packages.splitName(result.packageName).unscoped;
  const file = result.visibility === "public" ? CliBuild.STUB : CliBuild.ENTRY;
  const byName = style.code(`vp exec ${command} --help`);
  const toRun = result.linked ? byName : style.code(`node ${folder}/${file} --help`);
  const built = result.visibility === "public" ? `${style.code("vpr build")}, then ` : "";
  const next = tag("next", "info");
  return [
    `${next} run ${built}${toRun} to try it`,
    ...(result.linked
      ? []
      : [
          `${next} to run it as ${style.code(command)}, add ${style.code(`"${result.packageName}": "workspace:*"`)} to the root's devDependencies, then run ${style.code("vp install")} and ${byName}`,
        ]),
  ];
});

/**
 * How to test a new public Library: its tests import it by name, as a
 * consumer does, and its `exports` lead to `dist/`, which only a build writes.
 */
const howToTest = Effect.fnUntraced(function* (result: AddResult) {
  const { style, tag } = yield* PlanOutput.show;
  return result.visibility === "public"
    ? [
        `${tag("next", "info")} run ${style.code("vpr build")}, then ${style.code("vp test")}: its tests import it by name, from the dist/ a build writes`,
      ]
    : [];
});

const advice = Effect.fnUntraced(function* (result: AddResult) {
  const tools = yield* PlanOutput.advice(result);
  return [...tools, ...(yield* result.kind === "cli" ? howToRun(result) : howToTest(result))];
});

/** The `pkg add` command. */
export const add = Command.make(
  "add",
  {
    name: Options.nameArgument,
    kind: Questions.kindFlag,
    visibility: Questions.visibilityFlag,
    folder: Questions.folderFlag,
    link: Questions.linkFlag,
    dryRun: DryRun.flag,
    install: Options.installFlag,
  },
  (options) =>
    Effect.gen(function* () {
      const kind = yield* Questions.chooseKind(options.kind);
      // Before any other question, so nothing is answered for nothing.
      if (kind !== "cli" && Option.contains(options.link, true)) {
        return yield* LinkWithoutCli.make();
      }
      const visibility = yield* Questions.chooseVisibility(options.visibility);
      yield* Questions.checkGivenName({ name: options.name, visibility: Option.some(visibility) });
      // Given as a flag, it was checked before any question.
      if (Option.isNone(options.visibility) && visibility === "public") {
        yield* Compiler.requireInstalled;
      }
      const folder = yield* Questions.chooseFolder(options.folder);
      const name = yield* Questions.choosePackageName({ provided: options.name, visibility });
      const link =
        kind === "cli" &&
        (yield* Questions.chooseLink({ provided: options.link, command: name.name }));
      const templates = yield* Templates.Templates;
      const starter = yield* templates.starter(kind);
      const plan = yield* PlanTools.queueAfter(
        Plan.create({ kind, starter, folder, name, visibility, link }),
        { install: options.install, relinks: PlanTools.always },
      );
      const outcome = yield* (yield* Draft.Draft).commit;
      return AddResult.make({
        ...outcome,
        packageName: plan.packageName,
        packagePath: plan.packagePath,
        kind,
        visibility,
        linked: link,
      });
    }).pipe(RepoError.fromPlatformError, Output.command({ result: AddResult, text, advice })),
).pipe(
  DryRun.provide,
  Command.provideEffectDiscard((input) =>
    Option.contains(input.visibility, "public") ? Compiler.requireInstalled : Effect.void,
  ),
  Command.provideEffectDiscard((input) => Questions.checkGivenName(input)),
  Command.withDescription(
    `Create a package of one kind, its config generated, a README started for its author to write, and its first source and tests copied, in a folder under ${Workspaces.WHERE} a Workspace pattern reaches`,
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
      args: "@repo/widget --kind cli --visibility private --link",
      description: "Add a CLI that runs from its source, installed in the repo as widget",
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
