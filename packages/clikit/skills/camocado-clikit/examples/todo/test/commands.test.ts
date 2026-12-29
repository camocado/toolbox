/**
 * The `todo` CLI run in-process with `TestCli.run`, as its entry point runs
 * it, over files in memory, tools that run nothing and a terminal the test
 * scripts.
 */
import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, layer } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Command from "effect/cli/Command";
import * as TestTerminal from "effect/testing/TestTerminal";
import * as CliKit from "@camocado/clikit/CliKit";
import * as CliKitError from "@camocado/clikit/CliKitError";
import * as Draft from "@camocado/clikit/Draft";
import * as PackageManager from "@camocado/clikit/repo/PackageManager";
import * as TestCli from "@camocado/clikit/testing/TestCli";
import * as TestDraft from "@camocado/clikit/testing/TestDraft";
import * as TestFileSystem from "@camocado/clikit/testing/TestFileSystem";
import * as TestToolchain from "@camocado/clikit/testing/TestToolchain";
// The example has no package.json of its own, so no `#src/*` import: in a CLI of your own, import `#src/Cli`.
import * as Cli from "../src/Cli.ts";

const cwd = "/repo";
const file = "/repo/todo.json";

/**
 * What `bin.ts` runs, short of the platform and the Draft, on the tools
 * `toolchain` gives: each test gives its own Draft, and reads what the run wrote
 * from it.
 */
const programOn = <E, R>(toolchain: Layer.Layer<PackageManager.PackageManager, E, R>) =>
  Cli.make(toolchain).pipe(Command.run({ version: "0.0.0" }), Effect.provide(CliKit.layer()));

const run = (options: TestCli.Options) =>
  TestCli.run(programOn(TestToolchain.layer()), { cwd, ...options });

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

  // A command that works in the Repo reads the disk directly too, so the Draft
  // goes over the same files, and its tools list the packages among them.
  const repo = Layer.merge(
    TestToolchain.layer({ packages: ["packages/web", "packages/idle"] }),
    Layer.fresh(Draft.layerFileSystem),
  ).pipe(
    Layer.provideMerge(
      TestFileSystem.layer({
        files: {
          "/repo/pnpm-workspace.yaml": "packages: [packages/*]",
          "/repo/package.json": '{ "name": "acme" }',
          "/repo/todo.json": '["Ship it"]',
          "/repo/packages/web/package.json": '{ "name": "@acme/web" }',
          "/repo/packages/web/todo.json": '["Rest"]',
          "/repo/packages/idle/package.json": '{ "name": "@acme/idle" }',
        },
      }),
    ),
    Layer.provide(Layer.succeed(CliKit.Root, cwd)),
  );

  // Built for each test, since it holds what the run did.
  it.layer(repo, { buildPerTest: true })("in a Repo", (it) => {
    // The tools around the test, so the test can make them fail, and read from
    // `TestToolchain` what they ran.
    const tools = Layer.effect(PackageManager.PackageManager, PackageManager.PackageManager);
    const program = programOn(tools);

    it.effect("all lists the tasks of each package that has some, the root's first", () =>
      Effect.gen(function* () {
        const { code, stdout } = yield* TestCli.run(program, { cwd, args: ["all", "--json"] });
        expect(code).toBe(0);
        expect(JSON.parse(stdout)).toEqual({
          packages: [
            { name: "acme", tasks: ["Ship it"] },
            { name: "@acme/web", tasks: ["Rest"] },
          ],
        });
      }),
    );

    it.effect("all fails saying so when the packages can't be listed", () =>
      Effect.gen(function* () {
        const error = CliKitError.ProcessExited.make({ command: "vp pm ls", exitCode: 1 });
        yield* TestToolchain.failNext(TestToolchain.Failure.Packages({ error }));
        const { code, stderr } = yield* TestCli.run(program, { cwd, args: ["all"] });
        expect(code).toBe(1);
        expect(stderr).toContain("vp pm ls");
      }),
    );
  });
});
