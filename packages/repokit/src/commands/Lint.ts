/**
 * `lint check`, for what lint can't report itself. Running the linter is left
 * to the Repo's own scripts.
 */
import * as Command from "effect/cli/Command";
import { check } from "./LintCheck.ts";
import * as Options from "./internal/options.ts";

/** The `lint` command group. */
export const lint = Command.make("lint").pipe(
  Command.withDescription("Check the comments that turn lint rules off"),
  Options.examples([
    { args: "check", description: "List the comments that turn off every rule at once" },
    {
      args: "check --json",
      description: "How many files were checked, as JSON; failures still go to stderr",
    },
  ]),
  Command.withSubcommands([check]),
);
