import { Array, Effect, Schema } from "effect";
import { Argument, Command } from "effect/cli";
import * as Check from "@camocado/clikit/Check";
import * as Ask from "@camocado/clikit/Ask";
import * as Findings from "@camocado/clikit/Findings";
import * as Output from "@camocado/clikit/Output";
import * as Repo from "../../repo/repo.ts";
import * as Settings from "../../repo/settings.ts";
import * as SettingsFile from "../../repo/settings-file.ts";
import * as TsCompiler from "../../repo/ts-compiler.ts";
import * as Options from "../options.ts";
import * as Passed from "../passed.ts";
import * as PlanOutput from "../plan-output.ts";

/** @internal */
export const JsdocCheckResult = Schema.Struct({
  /** How many examples were checked, in every package. */
  checked: Schema.Int,
  /** Each package whose `src/` has examples, with how many. */
  packages: Schema.Array(Repo.PackageExamples),
});
/** @internal */
export interface JsdocCheckResult extends Schema.Schema.Type<typeof JsdocCheckResult> {}

/** @internal */
export const text = Effect.fnUntraced(function* ({ packages }: JsdocCheckResult) {
  const { style } = yield* PlanOutput.show;
  if (packages.length === 0) {
    const none = "No examples to check";
    return [yield* Passed.line({ count: 0, none, one: none, many: none })];
  }
  return yield* Effect.forEach(packages, ({ packageName, examples }) => {
    const name = style.code(packageName);
    return Passed.line({
      count: examples,
      none: `No examples to check in ${name}`,
      one: `1 example in ${name} typechecks`,
      many: `All ${examples} examples in ${name} typecheck`,
    });
  });
});

/** How a person fixes `tool` missing, by `rk config` or an install. */
const advice = (cli: string, tool: TsCompiler.Tool) => {
  const install = `add ${tool.installedBy} to the root's devDependencies and run vp install`;
  return tool.setting === "tsCompiler"
    ? `${install}, or set the compiler the Repo uses with ${cli} config --ts-compiler <tsc|tsrs>`
    : `${install}, or run the compiler alone with ${cli} config --no-effect-tsgo`;
};

/**
 * Typechecks the Repo's examples with `compiler`, or the Repo's own when it
 * is empty, and reports each error in them to `Findings`. When the Repo's own
 * needs a tool it hasn't installed, reports that instead, naming the setting,
 * and checks nothing.
 *
 * @internal
 */
export const checkExamples = Effect.fn("JsdocCheck.checkExamples")(function* (
  compiler: ReadonlyArray<string> = [],
) {
  const repo = yield* Repo.Repo;
  const findings = yield* Findings.Findings;
  const settings = yield* Settings.Current;
  if (!Array.isReadonlyArrayNonEmpty(compiler)) {
    const missing = yield* repo.missingTools(settings);
    if (Array.isReadonlyArrayNonEmpty(missing)) {
      const cli = yield* Ask.CommandTree;
      const location = yield* SettingsFile.pathIn(repo.root);
      yield* Effect.forEach(
        missing,
        (tool) =>
          findings.report({
            location,
            problem: `"${tool.setting}": ${JSON.stringify(settings[tool.setting])} runs ${tool.bin}, which isn't in node_modules/.bin`,
            fix: Findings.manual(advice(cli.name, tool)),
          }),
        { discard: true },
      );
      return { checked: 0, packages: [] } satisfies JsdocCheckResult;
    }
  }
  const { packages, failures } = yield* repo.checkExamples({
    compiler: Array.isReadonlyArrayNonEmpty(compiler) ? compiler : TsCompiler.command(settings),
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
  return { checked, packages } satisfies JsdocCheckResult;
});

/** @internal */
export const check = Command.make(
  "check",
  {
    compiler: Argument.String("compiler").pipe(
      Argument.withDescription(
        `A tsc-compatible compiler and its arguments for this run, after -- (default: the one ${Settings.asWritten("tsCompiler")} and ${Settings.asWritten("effectTsGo")} name)`,
      ),
      Argument.variadic(),
    ),
  },
  ({ compiler }) =>
    checkExamples(compiler).pipe(
      Check.failOnFindings,
      Output.command({ result: JsdocCheckResult, text }),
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
