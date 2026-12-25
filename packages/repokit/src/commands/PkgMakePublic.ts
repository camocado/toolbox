/**
 * `pkg make-public`, which makes a private package public.
 */
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as Command from "effect/cli/Command";
import * as Packages from "../repo/Packages.ts";
import * as Plan from "../repo/Plan.ts";
import * as PlanTools from "../repo/PlanTools.ts";
import * as RepoError from "../repo/RepoError.ts";
import * as Output from "@camocado/clikit/Output";
import * as Draft from "@camocado/clikit/Draft";
import * as DryRun from "@camocado/clikit/DryRun";
import * as PlanOutput from "./internal/planOutput.ts";
import * as Choices from "./internal/choices.ts";
import * as Options from "./internal/options.ts";
import * as Compiler from "./internal/pkg/compiler.ts";

/** What `pkg make-public` did. */
export const MakePublicResult = Schema.Union([
  Schema.TaggedStruct("MadePublic", {
    ...Draft.Committed.fields,
    /** Its name before. */
    from: Schema.String,
    /** Its name now. */
    to: Schema.String,
  }),
  /** Where a retry lands after a success: the planner refused, but nothing is left to do. */
  Schema.TaggedStruct("AlreadyPublic", {
    /** Its folder, absolute. */
    path: Schema.String,
  }),
]).pipe(Schema.toTaggedUnion("_tag"));
/** What `pkg make-public` did. */
export type MakePublicResult = typeof MakePublicResult.Type;

const text = MakePublicResult.match({
  AlreadyPublic: ({ path }) =>
    Effect.map(PlanOutput.show, (show) => [
      `${show.tag("already public", "caution")} ${show.path(path)}; nothing to change`,
    ]),
  MadePublic: (result) =>
    PlanOutput.planText(result, (show) => [
      `${show.tag("made public", "alteration")} ${show.style.code(result.from)} is now ${show.style.code(result.to)}`,
    ]),
});

const advice = MakePublicResult.match({
  AlreadyPublic: () => Effect.succeed([]),
  MadePublic: Effect.fnUntraced(function* (result) {
    const { style, tag } = yield* PlanOutput.show;
    return [
      ...(yield* PlanOutput.advice(result)),
      `${tag("next", "info")} run ${style.code("vpr build")}: from now on it runs from the dist/ a build writes, here as on npm`,
    ];
  }),
});

/** The `pkg make-public` command. */
export const makePublic = Command.make(
  "make-public",
  {
    name: Options.nameArgument,
    dryRun: DryRun.flag,
    install: Options.installFlag,
  },
  (options) =>
    Effect.gen(function* () {
      const draft = yield* Draft.Draft;
      const name = yield* Choices.choosePackage({
        provided: options.name,
        param: Options.nameArgument,
        message: "Which package?",
        choices: Packages.privatePackages,
        what: Choices.managed("private packages"),
      });
      const { members } = yield* Packages.current;
      const target = members.find(({ manifest }) => manifest.name === name);
      if (
        target !== undefined &&
        Packages.isPrivate(target) &&
        Packages.kindOf(target) === "library"
      ) {
        yield* Compiler.requireInstalled;
      }
      const planned = yield* PlanTools.queueAfter(Plan.makePublic({ name }), {
        install: options.install,
        relinks: PlanTools.always,
      }).pipe(
        Choices.listingAvailable(Packages.privatePackages),
        Effect.catchTag("RefusedAlreadyPublic", ({ dir }) =>
          Effect.succeed(MakePublicResult.cases.AlreadyPublic.make({ path: dir })),
        ),
      );
      if ("_tag" in planned) {
        return planned;
      }
      return MakePublicResult.cases.MadePublic.make({ ...(yield* draft.commit), ...planned });
    }).pipe(
      RepoError.fromPlatformError,
      Output.command({ result: MakePublicResult, text, advice }),
    ),
).pipe(
  DryRun.provide,
  Command.withDescription("Make a private package publishable to npm"),
  Options.examples([
    { args: "@repo/widget", description: "Publish under the repo's public scope" },
    { args: "@repo/widget --dry-run", description: "Show what would change, and change nothing" },
  ]),
);
