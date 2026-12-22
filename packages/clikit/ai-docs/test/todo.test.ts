/**
 * Tests of a CLI on CliKit, run in-process over files in memory.
 */
import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, layer } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Command from "effect/cli/Command";
import * as TestTerminal from "effect/testing/TestTerminal";
import * as CliKit from "@camocado/clikit/CliKit";
import * as Draft from "@camocado/clikit/Draft";
import * as TestCli from "@camocado/clikit/testing/TestCli";
import * as TestDraft from "@camocado/clikit/testing/TestDraft";
import { check } from "../todoCheck.ts";
import { remove } from "../todoRemove.ts";

// What the entry point runs, short of the platform and the Draft, which each test gives.
const cli = Command.make("todo").pipe(Command.withSubcommands([remove, check]), CliKit.withRunMode);
const program = Command.run(cli, { version: "0.0.0" }).pipe(Effect.provide(CliKit.layer()));

const cwd = "/repo";
const file = "/repo/todo.json";
const draftOf = (tasks: ReadonlyArray<string>) =>
  TestDraft.layer({ files: { [file]: JSON.stringify(tasks) } });

// The platform goes around the tests, never on `program`, where it would replace the scripted terminal.
layer(NodeServices.layer)("todo", (it) => {
  it.effect("rm removes the task picked, once confirmed", () =>
    Effect.gen(function* () {
      const { code, stdout } = yield* TestCli.run(program, {
        args: ["rm"],
        cwd,
        // The keys a person presses: Enter picks the first task, and `y` confirms.
        terminal: Effect.andThen(TestTerminal.inputKey("enter"), TestTerminal.inputText("y")),
      });
      expect({ code, stdout }).toEqual({ code: 0, stdout: "[updated] todo.json" });
      const draft = yield* Draft.Draft;
      const written = yield* draft.readFileString(file);
      expect(JSON.parse(written)).toEqual(["Rest"]);
    }).pipe(Effect.provide(draftOf(["Ship it", "Rest"]))),
  );

  it.effect("rm declined changes nothing, and says so in its Result", () =>
    Effect.gen(function* () {
      const { code, stdout } = yield* TestCli.run(program, {
        args: ["rm", "Ship it", "--json"],
        cwd,
        terminal: TestTerminal.inputText("n"),
      });
      expect(code).toBe(0);
      expect(JSON.parse(stdout)).toEqual({ _tag: "Aborted", task: "Ship it" });
    }).pipe(Effect.provide(draftOf(["Ship it"]))),
  );

  it.effect("rm names everything still missing when nobody can answer", () =>
    Effect.gen(function* () {
      // With no `terminal`, nobody can be asked. A run that fails doesn't fail the test.
      const { code, stderr } = yield* TestCli.run(program, { args: ["rm"], cwd });
      expect(code).toBe(1);
      expect(stderr).toContain("todo rm <task> --auto-confirm");
    }).pipe(Effect.provide(draftOf(["Ship it"]))),
  );

  it.effect("check fails listing what is wrong, and --fix fixes it", () =>
    Effect.gen(function* () {
      const found = yield* TestCli.run(program, { args: ["check"], cwd });
      expect(found.code).toBe(1);
      expect(found.stderr).toContain("[todo.json]: lists a task twice");
      const fixed = yield* TestCli.run(program, { args: ["check", "--fix"], cwd });
      expect(fixed).toMatchObject({ code: 0, stdout: "[updated] todo.json" });
    }).pipe(Effect.provide(draftOf(["Ship it", "Ship it"]))),
  );
});
