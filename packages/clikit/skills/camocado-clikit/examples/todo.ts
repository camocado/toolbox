/**
 * The `todo` CLI's root command, with its subcommands. The entry point,
 * `bin.ts`, runs it on Node over the disk, and the tests run it on a scripted
 * terminal over files in memory.
 */
import * as Command from "effect/cli/Command";
import * as Asking from "./asking.ts";
import * as Changes from "./changes.ts";
import * as Commands from "./commands.ts";
import * as Repo from "./repo.ts";

/** The version `--version` prints. */
export const version = "0.1.0";

/** The root command, short of the Draft and the run mode, which whoever runs it adds. */
export const cli = Command.make("todo").pipe(
  Command.withSubcommands([Commands.list, Changes.add, Asking.remove, Changes.check, Repo.all]),
);
