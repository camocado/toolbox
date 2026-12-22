/**
 * The `todo` CLI run in-process with `TestCli.run`, as its entry point runs
 * it, over files in memory and a terminal the test scripts.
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
// oxlint-disable-next-line no-restricted-imports -- The example has no package.json of its own, so no `#src/*` import: in a CLI of your own, import `#src/Cli`.
import { cli } from "../src/Cli.ts";

const cwd = "/repo";
const file = "/repo/todo.json";

/**
 * What `bin.ts` runs, short of the platform and the Draft: each test gives its
 * own Draft, and reads what the run wrote from it.
 */
const program = Command.run(cli, { version: "0.0.0" }).pipe(Effect.provide(CliKit.layer()));

const run = (options: TestCli.Options) => TestCli.run(program, { cwd, ...options });

/** A Draft whose `todo.json` holds `tasks`. */
const holding = (tasks: ReadonlyArray<string>) =>
  Effect.provide(TestDraft.layer({ files: { [file]: JSON.stringify(tasks) } }));

// The platform goes around the tests, never on `program`: there it would take
// the place of the scripted terminal and arguments.
layer(NodeServices.layer)("todo", (it) => {
  it.effect("rm removes the task picked, once confirmed", () =>
    Effect.gen(function* () {
      const { code, stdout } = yield* run({
        args: ["rm"],
        // The keys a person presses: Enter picks the first task, and `y` confirms.
        terminal: Effect.andThen(TestTerminal.inputKey("enter"), TestTerminal.inputText("y")),
      });
      expect({ code, stdout }).toEqual({ code: 0, stdout: "[updated] todo.json" });
      const written = yield* (yield* Draft.Draft).readFileString(file);
      expect(JSON.parse(written)).toEqual(["Rest"]);
    }).pipe(holding(["Ship it", "Rest"])),
  );

  it.effect("rm declined changes nothing, and says so in its Result", () =>
    Effect.gen(function* () {
      const { code, stdout } = yield* run({
        args: ["rm", "Ship it", "--json"],
        terminal: TestTerminal.inputText("n"),
      });
      expect(code).toBe(0);
      expect(JSON.parse(stdout)).toEqual({ _tag: "Aborted", task: "Ship it" });
    }).pipe(holding(["Ship it"])),
  );

  it.effect("rm names everything still missing when nobody can answer", () =>
    Effect.gen(function* () {
      // With no `terminal`, nobody can be asked. A run that fails doesn't
      // fail the test: assert on its code.
      const { code, stderr } = yield* run({ args: ["rm"] });
      expect(code).toBe(1);
      expect(stderr).toContain("todo rm <task> --auto-confirm");
    }).pipe(holding(["Ship it"])),
  );

  it.effect("check fails listing what is wrong, and --fix fixes it", () =>
    Effect.gen(function* () {
      const found = yield* run({ args: ["check"] });
      expect(found.code).toBe(1);
      expect(found.stderr).toContain("[todo.json]: lists a task twice");
      const fixed = yield* run({ args: ["check", "--fix"] });
      expect(fixed).toMatchObject({ code: 0, stdout: "[updated] todo.json" });
    }).pipe(holding(["Ship it", "Ship it"])),
  );

  it.effect("add --dry-run shows what it would change, and writes nothing", () =>
    Effect.gen(function* () {
      const { code, stdout } = yield* run({ args: ["add", "Rest", "--dry-run", "--json"] });
      expect(code).toBe(0);
      expect(JSON.parse(stdout)).toMatchObject({ dryRun: true, changes: [{ _tag: "Update" }] });
      const written = yield* (yield* Draft.Draft).readFileString(file);
      expect(JSON.parse(written)).toEqual(["Ship it"]);
    }).pipe(holding(["Ship it"])),
  );

  it.effect("list gives the tasks as JSON, and suggests adding one when there are none", () =>
    Effect.gen(function* () {
      const listed = yield* run({ args: ["list", "--json"] });
      expect(JSON.parse(listed.stdout)).toEqual({ tasks: [] });
      expect(listed.stderr).toContain("todo add <task>");
    }).pipe(holding([])),
  );
});
