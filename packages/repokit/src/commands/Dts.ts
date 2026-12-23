/**
 * `dts check`, for the declarations each public Library's build writes.
 */
import * as Command from "effect/cli/Command";
import { check } from "./DtsCheck.ts";
import * as Options from "./internal/options.ts";

/** The `dts` command group. */
export const dts = Command.make("dts").pipe(
  Command.withDescription("Check the .d.ts files each public Library's build writes"),
  Options.examples([
    {
      args: "check",
      description: "Typecheck the built .d.ts files as a strict consumer would",
    },
    {
      args: "check --json",
      description: "The packages checked, as JSON; failures still go to stderr",
    },
  ]),
  Command.withSubcommands([check]),
);
