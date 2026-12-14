import { Array, Effect, Schema } from "effect";
import { Argument, Command } from "effect/cli";
import * as Check from "@camocado/clikit/Check";
import * as Findings from "@camocado/clikit/Findings";
import * as Output from "@camocado/clikit/Output";
import * as Repo from "../../repo/repo.ts";
import * as Settings from "../../repo/settings.ts";
import * as Options from "../options.ts";
import * as PlanOutput from "../plan-output.ts";

/** @internal */
export const JsdocTypecheckResult = Schema.Struct({
  /** How many examples were checked, in every package. */
  checked: Schema.Int,
  /** Each package whose `src/` has examples, with how many. */
  packages: Schema.Array(Repo.PackageExamples),
});
/** @internal */
export interface JsdocTypecheckResult extends Schema.Schema.Type<typeof JsdocTypecheckResult> {}

/** @internal */
export const text = (result: JsdocTypecheckResult) =>
  Effect.map(PlanOutput.show, (show) =>
    result.packages.map(
      ({ packageName, examples }) =>
        `${show.tag("Checked", "info")} ${examples} example${examples === 1 ? "" : "s"} in ${show.style.code(packageName)}`,
    ),
  );

/**
 * Typechecks the Repo's examples with `compiler`, or the Repo's own when it
 * is empty, and reports each error in them to `Findings`.
 *
 * @internal
 */
export const checkExamples = Effect.fn("JsdocTypecheck.checkExamples")(function* (
  compiler: ReadonlyArray<string> = [],
) {
  const repo = yield* Repo.Repo;
  const findings = yield* Findings.Findings;
  const { tsCompilerCommand } = yield* Settings.Current;
  const { packages, failures } = yield* repo.checkExamples({
    compiler: Array.isReadonlyArrayNonEmpty(compiler) ? compiler : tsCompilerCommand,
  });
  yield* Effect.forEach(
    failures,
    ({ path, line, column, code, message }) =>
      findings.report({
        location: `${path}:${line}:${column}`,
        problem: `${code} ${message}`,
        fix: Findings.unknown,
      }),
    { discard: true },
  );
  const checked = packages.reduce((sum, one) => sum + one.examples, 0);
  return { checked, packages } satisfies JsdocTypecheckResult;
});

/** @internal */
export const typecheck = Command.make(
  "typecheck",
  {
    compiler: Argument.String("compiler").pipe(
      Argument.withDescription(
        `A tsc-compatible compiler and its arguments for this run, after -- (default: ${Settings.asWritten("tsCompilerCommand")})`,
      ),
      Argument.variadic(),
    ),
  },
  ({ compiler }) =>
    checkExamples(compiler).pipe(
      Check.failOnFindings,
      Output.command({ result: JsdocTypecheckResult, text }),
    ),
).pipe(
  Command.withDescription(
    "Typecheck the ts examples in JSDoc comments, each in its own package; writes nothing that stays",
  ),
  Options.examples([
    {
      args: "",
      description: "With the Repo's compiler; exit 1 listing each error in the examples",
    },
    {
      args: "--json",
      description: "The packages checked, as JSON; failures still go to stderr",
    },
  ]),
);
