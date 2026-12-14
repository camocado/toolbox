import { Effect, Schema } from "effect";
import { Command } from "effect/cli";
import * as Check from "@camocado/clikit/Check";
import * as Output from "@camocado/clikit/Output";
import * as Repo from "../../repo/repo.ts";
import * as RepoError from "../../repo/repo-error.ts";
import * as Settings from "../../repo/settings.ts";
import * as Options from "../options.ts";
import * as PlanOutput from "../plan-output.ts";

/** @internal */
export const AiDocCheckResult = Schema.Struct({
  /** How many Markdown files were checked. */
  checked: Schema.Int,
});
/** @internal */
export interface AiDocCheckResult extends Schema.Schema.Type<typeof AiDocCheckResult> {}

/** @internal */
export const text = ({ checked }: AiDocCheckResult) =>
  Effect.map(PlanOutput.show, ({ tag }) => [
    `${tag("Checked", "info")} ${checked} Markdown file${checked === 1 ? "" : "s"}`,
  ]);

/** @internal */
export const check = Command.make("check", {}, () =>
  Effect.flatMap(Repo.Repo, (repo) => repo.checkAiDocs).pipe(
    RepoError.draftFailed,
    Check.failOnFindings,
    Output.command({ result: AiDocCheckResult, text }),
  ),
).pipe(
  Command.withDescription(
    `Check the Markdown files in the folders ${Settings.asWritten("aiDocs")} names: links and images lead to a file, each [[skill-name]] is a skill, and each ROUTER.md links to what is beside it; changes nothing`,
  ),
  Options.examples([
    { args: "", description: "Exit 1 listing each link, skill name and router that is wrong" },
    {
      args: "--json",
      description: "How many files were checked, as JSON; failures still go to stderr",
    },
  ]),
);
