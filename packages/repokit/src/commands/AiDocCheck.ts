/**
 * `ai-doc check`, which checks the links, skill names and routers of the AI docs.
 */
import * as Array from "effect/Array";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as Command from "effect/cli/Command";
import * as Check from "@camocado/clikit/Check";
import * as Output from "@camocado/clikit/Output";
import * as Repo from "../repo/Repo.ts";
import * as RepoError from "../repo/RepoError.ts";
import * as Options from "./internal/options.ts";
import * as Passed from "./internal/passed.ts";

/** What `ai-doc check` read. */
export const AiDocCheckResult = Schema.Struct({
  /** How many Markdown files were checked. */
  checked: Schema.Int,
});
/** What `ai-doc check` read. */
export interface AiDocCheckResult extends Schema.Schema.Type<typeof AiDocCheckResult> {}

/** What holds when `ai-doc check` finds nothing. */
export const text = ({ checked }: AiDocCheckResult) =>
  Effect.map(
    Passed.line({
      count: checked,
      none: "No Markdown files to check",
      one: "1 Markdown file has no broken links, skill names or routers",
      many: `All ${checked} Markdown files have no broken links, skill names or routers`,
    }),
    Array.of,
  );

/** The `ai-doc check` command. */
export const check = Command.make("check", {}, () =>
  Effect.flatMap(Repo.Repo, (repo) => repo.checkAiDocs).pipe(
    RepoError.draftFailed,
    Check.failOnFindings,
    Effect.map((checked) => AiDocCheckResult.make(checked)),
    Output.command({ result: AiDocCheckResult, text }),
  ),
).pipe(
  Command.withDescription(
    `Check the AI docs, the Markdown files in ai-docs/, in each package's own ai-docs/, and in work/'s shared docs and each area's _ai-docs/: links and images lead to a file, one the package ships from a package's own, each [[skill-name]] is a skill, and each +router.md has one <!-- router --> block, of entries alone, that links to what is beside it; changes nothing`,
  ),
  Options.examples([
    { args: "", description: "Exit 1 listing each link, skill name and router that is wrong" },
    {
      args: "--json",
      description: "How many files were checked, as JSON; failures still go to stderr",
    },
  ]),
);
