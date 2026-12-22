/**
 * `pkg make-public`, which makes a private package public.
 */
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as Command from "effect/cli/Command";
import * as Repo from "../repo/Repo.ts";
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
  MadePublic: PlanOutput.advice,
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
      const repo = yield* Repo.Repo;
      const draft = yield* Draft.Draft;
      const name = yield* Choices.choosePackage({
        provided: options.name,
        param: Options.nameArgument,
        message: "Which package?",
        choices: repo.privatePackages,
        what: Choices.managed("private packages"),
      });
      const planned = yield* repo.planMakePublic({ name, install: options.install }).pipe(
        Choices.listingAvailable(repo.privatePackages),
        Effect.catchTag("RefusedAlreadyPublic", ({ dir }) =>
          Effect.succeed(MakePublicResult.cases.AlreadyPublic.make({ path: dir })),
        ),
      );
      if ("_tag" in planned) {
        return planned;
      }
      return MakePublicResult.cases.MadePublic.make({ ...(yield* draft.commit), ...planned });
    }).pipe(RepoError.draftFailed, Output.command({ result: MakePublicResult, text, advice })),
).pipe(
  DryRun.provide,
  Command.provideEffectDiscard(Compiler.requireInstalled),
  Command.withDescription("Make a private package publishable to npm"),
  Options.examples([
    { args: "@repo/widget", description: "Publish under the repo's public scope" },
    { args: "@repo/widget --dry-run", description: "Show what would change, and change nothing" },
  ]),
);
