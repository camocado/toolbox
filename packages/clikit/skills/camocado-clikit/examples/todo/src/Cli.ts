/**
 * The root command: what the CLI is, and the commands it has. Each command is
 * a module of its own in `commands/`.
 */
import type * as Layer from "effect/Layer";
import * as Command from "effect/cli/Command";
import * as CliKit from "@camocado/clikit/CliKit";
import type * as PackageManager from "@camocado/clikit/repo/PackageManager";
import { add } from "./commands/Add.ts";
import * as All from "./commands/All.ts";
import { check } from "./commands/Check.ts";
import { list } from "./commands/List.ts";
import { remove } from "./commands/Remove.ts";

/**
 * The CLI, on the Repo's tools that `toolchain` gives: `bin.ts` finds the real
 * ones, and a test gives its own. `CliKit.withRunMode` goes last: it adds
 * `--json` and `--no-input` to every command, and a command that asks doesn't
 * compile without it.
 */
export const make = <E, R>(toolchain: Layer.Layer<PackageManager.PackageManager, E, R>) =>
  Command.make("todo").pipe(
    Command.withDescription("Keep a list of tasks in todo.json"),
    Command.withSubcommands([list, add, remove, check, All.make(toolchain)]),
    CliKit.withRunMode,
  );
