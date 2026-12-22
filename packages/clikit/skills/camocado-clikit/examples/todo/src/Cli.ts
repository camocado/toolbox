/**
 * The root command: what the CLI is, and the commands it has. Each command is
 * a module of its own in `commands/`.
 */
import * as Command from "effect/cli/Command";
import * as CliKit from "@camocado/clikit/CliKit";
import { add } from "./commands/Add.ts";
import { all } from "./commands/All.ts";
import { check } from "./commands/Check.ts";
import { list } from "./commands/List.ts";
import { remove } from "./commands/Remove.ts";

/**
 * The CLI. `CliKit.withRunMode` goes last: it adds `--json` and `--no-input`
 * to every command, and a command that asks doesn't compile without it.
 */
export const cli = Command.make("todo").pipe(
  Command.withDescription("Keep a list of tasks in todo.json"),
  Command.withSubcommands([list, add, remove, check, all]),
  CliKit.withRunMode,
);
