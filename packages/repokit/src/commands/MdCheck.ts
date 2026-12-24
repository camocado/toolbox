/**
 * `md check`, which checks where the links and images in the Repo's Markdown lead.
 */
import * as Array from "effect/Array";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as Command from "effect/cli/Command";
import * as Check from "@camocado/clikit/Check";
import * as Output from "@camocado/clikit/Output";
import * as Repo from "../repo/Repo.ts";
import * as RepoError from "../repo/RepoError.ts";
import * as Skills from "../repo/Skills.ts";
import * as Options from "./internal/options.ts";
import * as Passed from "./internal/passed.ts";

/** What `md check` read. */
export const MdCheckResult = Schema.Struct({
  /** How many Markdown files were checked. */
  checked: Schema.Int,
});
/** What `md check` read. */
export interface MdCheckResult extends Schema.Schema.Type<typeof MdCheckResult> {}

/** What holds when `md check` finds nothing. */
export const text = ({ checked }: MdCheckResult) =>
  Effect.map(
    Passed.line({
      count: checked,
      none: "No Markdown files to check",
      one: "1 Markdown file has no broken links",
      many: `All ${checked} Markdown files have no broken links`,
    }),
    Array.of,
  );

/** The `md check` command. */
export const check = Command.make("check", {}, () =>
  Effect.flatMap(Repo.Repo, (repo) => repo.checkMarkdown).pipe(
    RepoError.draftFailed,
    Check.failOnFindings,
    Effect.map((checked) => MdCheckResult.make(checked)),
    Output.command({ result: MdCheckResult, text }),
  ),
).pipe(
  Command.withDescription(
    `Check that each link and image in the repo's Markdown files leads to a file or folder in the repo, and in a file a public package ships, its README included, to one that ships with it. Covers every Markdown file git doesn't ignore but those in ${Skills.WHERE}; follows no link to the web, and changes nothing`,
  ),
  Options.examples([
    { args: "", description: "Exit 1 listing each link and image that leads nowhere" },
    {
      args: "--json",
      description: "How many files were checked, as JSON; failures still go to stderr",
    },
  ]),
);
