/**
 * `dts check`, which typechecks the declarations public Libraries ship.
 */
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Command from "effect/cli/Command";
import * as Check from "@camocado/clikit/Check";
import * as Findings from "@camocado/clikit/Findings";
import * as Output from "@camocado/clikit/Output";
import type * as CompilerRun from "../repo/CompilerRun.ts";
import * as Declarations from "../repo/Declarations.ts";
import * as RepoError from "../repo/RepoError.ts";
import * as Settings from "../repo/Settings.ts";
import * as TsCompiler from "../repo/TsCompiler.ts";
import * as MissingTools from "./internal/missingTools.ts";
import * as Options from "./internal/options.ts";
import * as Passed from "./internal/passed.ts";
import * as PlanOutput from "./internal/planOutput.ts";

/** What `dts check` read. */
export const DtsCheckResult = Schema.Struct({
  /** How many declaration files were checked, in every package. */
  checked: Schema.Int,
  /** Each public Library that is built, with how many it has. */
  packages: Schema.Array(Declarations.PackageDeclarations),
});
/** What `dts check` read. */
export interface DtsCheckResult extends Schema.Schema.Type<typeof DtsCheckResult> {}

/** What holds for each package when `dts check` finds nothing. */
export const text = Effect.fnUntraced(function* ({ packages }: DtsCheckResult) {
  const { style } = yield* PlanOutput.show;
  if (packages.length === 0) {
    const none = "No public Libraries to check";
    return [yield* Passed.line({ count: 0, none, one: none, many: none })];
  }
  return yield* Effect.forEach(
    packages,
    ({ packageName, declarations }) => {
      const name = style.code(packageName);
      return Passed.line({
        count: declarations,
        none: `No declaration files to check in ${name}`,
        one: `1 declaration file in ${name} typechecks`,
        many: `All ${declarations} declaration files in ${name} typecheck`,
      });
    },
    { concurrency: 1 },
  );
});

/**
 * Typechecks every public Library's built declarations with the compiler that
 * built them, and reports to `Findings` each error, and each Library that isn't
 * built. When that compiler isn't installed, reports that instead, and checks
 * nothing.
 */
export const checkDeclarations = Effect.fn("DtsCheck.checkDeclarations")(function* () {
  const findings = yield* Findings.Findings;
  const { tsCompiler } = yield* Settings.Current;
  if (yield* MissingTools.report([TsCompiler.compiler(tsCompiler)])) {
    return DtsCheckResult.make({ checked: 0, packages: [] });
  }
  const { packages, unbuilt, failures, stopped } = yield* Declarations.check({
    compiler: [tsCompiler],
  });
  yield* Effect.forEach(
    unbuilt,
    (location) =>
      findings.report({
        location,
        problem: "has no declarations in dist/ to check",
        fix: Findings.manual("build the package, then check again"),
      }),
    { concurrency: 1, discard: true },
  );
  const reportError = (
    { path, line, column, code, message }: CompilerRun.CompilerError,
    fix: ReturnType<typeof Findings.manual> | typeof Findings.unknown,
  ) =>
    findings.report({
      location: `${path}:${line}:${column}`,
      problem: `${code} ${message}`,
      fix,
    });
  yield* Effect.forEach(
    stopped,
    (error) =>
      reportError(error, Findings.manual("the compiler checks nothing until this is fixed")),
    { concurrency: 1, discard: true },
  );
  yield* Effect.forEach(
    failures,
    (failure) =>
      reportError(
        failure,
        Option.match(Declarations.leftOut(failure), {
          onNone: () => Findings.unknown,
          onSome: (name) =>
            Findings.manual(
              `likely because ${name} is marked @internal, so the build left it out: make ${name} public, or keep it out of the public declaration, then build again`,
            ),
        }),
      ),
    { concurrency: 1, discard: true },
  );
  const checked = packages.reduce((sum, one) => sum + one.declarations, 0);
  return DtsCheckResult.make({ checked, packages });
});

/** The `dts check` command. */
export const check = Command.make("check", {}, () =>
  checkDeclarations().pipe(
    RepoError.fromPlatformError,
    Check.failOnFindings,
    Output.command({ result: DtsCheckResult, text }),
  ),
).pipe(
  Command.withDescription(
    "Typecheck the .d.ts files in each public Library's dist/ as a consumer without skipLibCheck would, which finds a public declaration that names an @internal one. Build first; changes nothing",
  ),
  Options.examples([
    { args: "", description: "Exit 1 listing each error in the built .d.ts files" },
    {
      args: "--json",
      description: "The packages checked, as JSON; failures still go to stderr",
    },
  ]),
);
