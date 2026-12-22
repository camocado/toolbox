/**
 * `md check`, for every Markdown file in the Repo, its AI docs included.
 */
import * as Command from "effect/cli/Command";
import { check } from "./MdCheck.ts";
import * as Options from "./internal/options.ts";

/** The `md` command group. */
export const md = Command.make("md").pipe(
  Command.withDescription("Check the repo's Markdown files"),
  Options.examples([
    { args: "check", description: "List the links and images that lead nowhere" },
    {
      args: "check --json",
      description: "How many files were checked, as JSON; failures still go to stderr",
    },
  ]),
  Command.withSubcommands([check]),
);
