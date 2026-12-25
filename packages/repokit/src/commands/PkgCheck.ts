/**
 * `pkg check`, which holds every package to the Repo's conventions.
 */
import * as Effect from "effect/Effect";
import * as Command from "effect/cli/Command";
import * as Check from "@camocado/clikit/Check";
import * as Draft from "@camocado/clikit/Draft";
import * as Output from "@camocado/clikit/Output";
import * as PackageRules from "../repo/PackageRules.ts";
import * as PlanTools from "../repo/PlanTools.ts";
import * as RepoError from "../repo/RepoError.ts";
import * as Options from "./internal/options.ts";
import * as Passed from "./internal/passed.ts";

/**
 * What `--fix` changed, then what holds for every package.
 */
export const text = Effect.fnUntraced(function* (
  result: Draft.Committed,
  { packages }: PackageRules.Checked,
) {
  return [
    ...(yield* Draft.outputText(result)),
    yield* Passed.line({
      count: packages,
      none: "No packages to check",
      one: "1 package is set up correctly in package.json and tsconfig.build.json",
      many: `All ${packages} packages are set up correctly in package.json and tsconfig.build.json`,
    }),
  ];
});

/**
 * `PackageRules.check` over the Repo as the run has left it, with the tools that
 * follow its fixes queued to run once the Draft is committed.
 */
export const checkPackages = PlanTools.queueAfter(PackageRules.check(), {
  install: true,
  relinks: ({ relinks }) => relinks,
});

/** The `pkg check` command. */
export const check = Command.make("check", { fix: Check.flag }, () =>
  Effect.gen(function* () {
    const draft = yield* Draft.Draft;
    const checked = yield* checkPackages;
    return { ...(yield* draft.commit), checked };
  }).pipe(
    RepoError.fromPlatformError,
    Check.failOnFindings,
    // `checked` is for the text alone: the Result is what `--json` prints.
    Effect.flatMap(({ checked, ...result }) =>
      Effect.succeed(Draft.Committed.make(result)).pipe(
        Output.command({ result: Draft.Committed, text: (result) => text(result, checked) }),
      ),
    ),
  ),
).pipe(
  Check.provide,
  Command.withDescription(
    "Check every package against the Repo: blocked internals, source imports, public build scripts and configs, and build references; that each package is named in the scope of its visibility, its folder is named as it is, and no two share a name; that no packages depend on each other in a cycle, devDependencies included; that the peers catalog allows the versions the Repo installs; that vite is overridden with the core Vite+ runs tests on; and that apps are private, with no exports, and nothing depends on one. --fix writes what can be derived. The rest needs a decision",
  ),
  Options.examples([
    { args: "", description: "List what is out of place, and change nothing (CI)" },
    { args: "--fix", description: "Fix what can be derived, and list what needs a decision" },
  ]),
);
