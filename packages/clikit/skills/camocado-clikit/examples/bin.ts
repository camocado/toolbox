/**
 * The entry point: the CLI on Node, over the disk. Bundled, it is the file a
 * CLI's Vite config names as its entry, `src/bin.ts`.
 */
import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Command from "effect/cli/Command";
import * as CliKit from "@camocado/clikit/CliKit";
import * as Draft from "@camocado/clikit/Draft";
import * as Todo from "./todo.ts";

const cli = Todo.cli.pipe(
  // The CLI's own services go on the root command, so a failure building one
  // prints like any other error.
  Command.provide(Draft.layerFileSystem),
  // Last, so `--json` and `--no-input` reach every subcommand. A command that
  // asks doesn't compile without it.
  CliKit.withRunMode,
);

Command.run(cli, { version: Todo.version }).pipe(
  // Without a `rootMarker`, the Root is the folder the CLI runs in. Give one,
  // such as "pnpm-workspace.yaml", for a CLI that works on a project from
  // anywhere inside it. The platform goes here alone: a test gives its own.
  Effect.provide(CliKit.layer().pipe(Layer.provideMerge(NodeServices.layer))),
  NodeRuntime.runMain,
);
