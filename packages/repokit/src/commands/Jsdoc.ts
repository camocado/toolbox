/**
 * `jsdoc check`, for the JSDoc comments in each package's `src/`.
 */
import * as Command from "effect/cli/Command";
import { check } from "./JsdocCheck.ts";
import * as Options from "./internal/options.ts";

/** The `jsdoc` command group. */
export const jsdoc = Command.make("jsdoc").pipe(
  Command.withDescription("Check the JSDoc comments in each package's src/"),
  Options.examples([
    {
      args: "check",
      description: "Typecheck the ts examples in JSDoc comments with the Repo's compiler",
    },
    {
      args: "check --json",
      description: "The packages checked, as JSON; failures still go to stderr",
    },
  ]),
  Command.withSubcommands([check]),
);
