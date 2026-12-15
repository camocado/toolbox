import { Effect, Schema } from "effect";
import { Command } from "effect/cli";
import * as Repo from "../../repo/repo.ts";
import * as RepoError from "../../repo/repo-error.ts";
import * as Output from "@camocado/clikit/Output";
import * as Draft from "@camocado/clikit/Draft";
import * as DryRun from "@camocado/clikit/DryRun";
import * as PlanOutput from "../plan-output.ts";
import * as Choices from "../choices.ts";
import * as Options from "../options.ts";
import * as Compiler from "./compiler.ts";

/** @internal */
export const MakePublicResult = Schema.Union([
  Schema.TaggedStruct("MadePublic", {
    ...Draft.Committed.fields,
    from: Schema.String,
    to: Schema.String,
  }),
  /** Where a retry lands after a success: the planner refused, but nothing is left to do. */
  Schema.TaggedStruct("AlreadyPublic", { path: Schema.String }),
]).pipe(Schema.toTaggedUnion("_tag"));
/** @internal */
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

/** @internal */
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
      // Before any question: a public package's build script runs the compiler.
      yield* Compiler.requireInstalled;
      const name = yield* Choices.choosePackage({
        provided: options.name,
        param: Options.nameArgument,
        message: "Which package?",
        choices: repo.privatePackages,
        what: yield* Choices.managed("private packages"),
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
  Command.withDescription("Make a private package publishable to npm"),
  Options.examples([
    { args: "@repo/widget", description: "Publish under the repo's public scope" },
    { args: "@repo/widget --dry-run", description: "Show what would change, and change nothing" },
  ]),
);
