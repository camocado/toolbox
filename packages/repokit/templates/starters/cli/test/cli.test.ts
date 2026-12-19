import { NodeServices } from "@effect/platform-node";
import { expect, it } from "@effect/vitest";
import * as CliKit from "@camocado/clikit/CliKit";
import { Effect, Layer, Stdio } from "effect";
import { Command } from "effect/cli";
import { TestConsole } from "effect/testing";
import { cli } from "#src/internal/cli";

/** Runs the CLI as `bin.ts` does, with `args` as the command line, and gives its stdout. */
const run = Effect.fnUntraced(function* (args: ReadonlyArray<string>) {
  const platform = Layer.merge(NodeServices.layer, Stdio.layerTest({ args: Effect.succeed(args) }));
  yield* Command.run(cli, { version: "0.0.0" }).pipe(
    Effect.provide(CliKit.layer().pipe(Layer.provideMerge(platform))),
  );
  return (yield* TestConsole.logLines).join("\n");
});

it.effect("greet greets the name it is given, as JSON under --json", () =>
  Effect.gen(function* () {
    expect(JSON.parse(yield* run(["greet", "Ada", "--json"]))).toEqual({ greeting: "Hello, Ada!" });
  }),
);
