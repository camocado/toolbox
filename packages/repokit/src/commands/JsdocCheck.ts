/**
 * `jsdoc check`, which typechecks the examples in doc comments.
 */
import * as Array from "effect/Array";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Argument from "effect/cli/Argument";
import * as Command from "effect/cli/Command";
import * as Check from "@camocado/clikit/Check";
import * as Ask from "@camocado/clikit/Ask";
import * as Findings from "@camocado/clikit/Findings";
import * as Output from "@camocado/clikit/Output";
import * as Repo from "../repo/Repo.ts";
import * as Settings from "../repo/Settings.ts";
import * as SettingsFile from "../repo/SettingsFile.ts";
import * as TsCompiler from "../repo/TsCompiler.ts";
import * as Options from "./internal/options.ts";
import * as Passed from "./internal/passed.ts";
import * as PlanOutput from "./internal/planOutput.ts";

/** What `jsdoc check` read. */
export const JsdocCheckResult = Schema.Struct({
  /** How many examples were checked, in every package. */
  checked: Schema.Int,
  /** Each package whose `src/` has examples, with how many. */
  packages: Schema.Array(Repo.PackageExamples),
});
/** What `jsdoc check` read. */
export interface JsdocCheckResult extends Schema.Schema.Type<typeof JsdocCheckResult> {}

/** What holds for each package when `jsdoc check` finds nothing. */
export const text = Effect.fnUntraced(function* ({ packages }: JsdocCheckResult) {
  const { style } = yield* PlanOutput.show;
  if (packages.length === 0) {
    const none = "No examples to check";
    return [yield* Passed.line({ count: 0, none, one: none, many: none })];
  }
  return yield* Effect.forEach(
    packages,
    ({ packageName, examples }) => {
      const name = style.code(packageName);
      return Passed.line({
        count: examples,
        none: `No examples to check in ${name}`,
        one: `1 example in ${name} typechecks`,
        many: `All ${examples} examples in ${name} typecheck`,
      });
    },
    { concurrency: 1 },
  );
});

/**
 * Typechecks the Repo's examples with `compiler`, or the Repo's own when it
 * is empty, and reports each error in them to `Findings`. When the Repo's own
 * needs a tool it hasn't installed, reports that instead, naming the setting,
 * and checks nothing.
 */
export const checkExamples = Effect.fn("JsdocCheck.checkExamples")(function* (
  compiler: ReadonlyArray<string> = [],
) {
  const repo = yield* Repo.Repo;
  const findings = yield* Findings.Findings;
  const settings = yield* Settings.Current;
  const given = Array.isReadonlyArrayNonEmpty(compiler) ? Option.some(compiler) : Option.none();
  if (Option.isNone(given)) {
    const missing = yield* repo.missingTools(TsCompiler.tools(settings));
    if (Array.isReadonlyArrayNonEmpty(missing)) {
      const cli = yield* Ask.CommandTree;
      const location = yield* SettingsFile.pathIn(repo.root);
      yield* Effect.forEach(
        missing,
        (tool) =>
          findings.report({
            location,
            problem: `"${tool.setting}": ${JSON.stringify(settings[tool.setting])} runs ${tool.bin}, which isn't in node_modules/.bin`,
            fix: Findings.manual(TsCompiler.fix({ cli: cli.name, tool })),
          }),
        { concurrency: 1, discard: true },
      );
      return JsdocCheckResult.make({ checked: 0, packages: [] });
    }
  }
  const { packages, failures } = yield* repo.checkExamples({
    compiler: Option.getOrElse(given, () => TsCompiler.command(settings)),
  });
  yield* Effect.forEach(
    failures,
    ({ path, line, column, code, message }) =>
      findings.report({
        location: `${path}:${line}:${column}`,
        problem: `${code} ${message}`,
        fix: Findings.unknown,
      }),
    { concurrency: 1, discard: true },
  );
  const checked = packages.reduce((sum, one) => sum + one.examples, 0);
  return JsdocCheckResult.make({ checked, packages });
});

/** The `jsdoc check` command. */
export const check = Command.make(
  "check",
  {
    compiler: Argument.String("compiler").pipe(
      Argument.withDescription(
        `A tsc-compatible compiler and its arguments for this run, after -- (default: the one ${Settings.asWritten({ key: "tsCompiler" })} and ${Settings.asWritten({ key: "effectTsGo" })} name)`,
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
