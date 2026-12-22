/**
 * `skill check`, for the skill rk writes into the Repo.
 */
import * as Command from "effect/cli/Command";
import { check } from "./SkillCheck.ts";
import * as Options from "./internal/options.ts";

/** The `skill` command group. */
export const skill = Command.make("skill").pipe(
  Command.withDescription(
    "Check the skill that tells agents where the docs of @camocado/* packages are",
  ),
  Options.examples([
    { args: "check", description: "Say whether the skill is missing or stale" },
    { args: "check --fix", description: "Write the skill as this rk has it" },
  ]),
  Command.withSubcommands([check]),
);
