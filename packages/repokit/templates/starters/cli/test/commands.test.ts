/* oxlint-disable camocado/no-internal-imports -- A CLI exports no modules, so the test that runs its commands imports them from src/. */
import { NodeServices } from "@effect/platform-node";
import { expect, layer } from "@effect/vitest";
import * as CliKit from "@camocado/clikit/CliKit";
import * as TestCli from "@camocado/clikit/testing/TestCli";
import { Effect } from "effect";
import { Command } from "effect/cli";
import { cli } from "#src/internal/cli";

/** The CLI, as `bin.ts` runs it. */
const program = Command.run(cli, { version: "0.0.0" }).pipe(Effect.provide(CliKit.layer()));

layer(NodeServices.layer)("cli", (it) => {
  it.effect("greet greets the name it is given, as JSON under --json", () =>
    Effect.gen(function* () {
      const { code, stdout } = yield* TestCli.run(program, { args: ["greet", "Ada", "--json"] });
      expect(code).toBe(0);
      expect(JSON.parse(stdout)).toEqual({ greeting: "Hello, Ada!" });
    }),
  );
});
