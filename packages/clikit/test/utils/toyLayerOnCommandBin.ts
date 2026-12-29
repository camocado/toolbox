import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Effect from "effect/Effect";
import * as Command from "effect/cli/Command";
import * as CliKit from "@camocado/clikit/CliKit";

/**
 * A toy CLI's entry point with `CliKit.layer` on its command, inside
 * `Command.run`, and not around it, for a test to run as a process of its own.
 */

const toy = Command.make("toy", {}, () => Effect.void).pipe(Command.provide(CliKit.layer()));

Command.run(toy, { version: "1.2.3" }).pipe(
  Effect.provide(NodeServices.layer),
  NodeRuntime.runMain(CliKit.runMainOptions),
);
