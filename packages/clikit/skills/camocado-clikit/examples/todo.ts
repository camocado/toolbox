/**
 * The `todo` CLI put together, short of the platform: the entry point,
 * `bin.ts`, runs it on Node, and the tests on a scripted terminal.
 */
import * as Effect from "effect/Effect";
import type * as Layer from "effect/Layer";
import * as Command from "effect/cli/Command";
import * as CliKit from "@camocado/clikit/CliKit";
import type * as Draft from "@camocado/clikit/Draft";
import { remove } from "./asking.ts";
import { add, check } from "./changes.ts";
import { list } from "./commands.ts";
import { all } from "./repo.ts";

/**
 * The root command, over `draft`: the disk's when it runs, one in memory in a
 * test.
 */
export const make = <E, R>(draft: Layer.Layer<Draft.Draft, E, R>) =>
  Command.make("todo").pipe(
    Command.withSubcommands([list, add, remove, check, all]),
    // The CLI's own services go on the root command, so a failure building
    // one prints like any other error.
    Command.provide(draft),
    // Last, so `--json` and `--no-input` reach every subcommand. A command
    // that asks doesn't compile without it.
    CliKit.withRunMode,
  );

/** What the entry point runs, short of the platform. */
export const program = <E, R>(draft: Layer.Layer<Draft.Draft, E, R>) =>
  Command.run(make(draft), { version: "0.1.0" }).pipe(
    // Without a `rootMarker`, the Root is the folder the CLI runs in. Give one,
    // such as "pnpm-workspace.yaml", for a CLI that works on a project from
    // anywhere inside it.
    Effect.provide(CliKit.layer()),
  );
