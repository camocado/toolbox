/**
 * The root command: what the CLI is, and the commands it has. Each command is
 * a module of its own in `commands/`.
 */
import * as CliKit from "@camocado/clikit/CliKit";
import * as Command from "effect/cli/Command";
import { greet } from "./commands/greet.ts";

/**
 * The CLI. `CliKit.withRunMode` goes last: it adds `--json` and `--no-input`
 * to every command.
 *
 * @internal
 */
export const cli = Command.make("mycli").pipe(
  Command.withDescription("An example CLI"),
  Command.withSubcommands([greet]),
  CliKit.withRunMode,
);
