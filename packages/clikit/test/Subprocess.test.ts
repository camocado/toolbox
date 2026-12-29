import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, layer } from "@effect/vitest";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Ref from "effect/Ref";
import * as Schema from "effect/Schema";
import * as Sink from "effect/Sink";
import * as Stdio from "effect/Stdio";
import * as Stream from "effect/Stream";
import * as Command from "effect/cli/Command";
import * as ChildProcess from "effect/process/ChildProcess";
import * as CliKit from "@camocado/clikit/CliKit";
import * as Output from "@camocado/clikit/Output";
import * as Subprocess from "@camocado/clikit/Subprocess";
import * as TestCli from "@camocado/clikit/testing/TestCli";

const record = ({
  output,
  chunk,
}: {
  readonly output: Ref.Ref<string>;
  readonly chunk: string | Uint8Array;
}) =>
  Ref.update(output, (text) =>
    text.concat(typeof chunk === "string" ? chunk : new TextDecoder().decode(chunk)),
  );

const runCli = ({
  tool,
  stdio,
}: {
  readonly tool: Subprocess.Run;
  readonly stdio?: Partial<Stdio.Stdio>;
}) => {
  const command = Command.make("test", {}, () =>
    Subprocess.run(tool).pipe(
      Effect.as({ completed: true }),
      Output.command({
        result: Schema.Struct({ completed: Schema.Boolean }),
        text: () => Effect.succeed(["Completed"]),
      }),
    ),
  );
  const args = ["--json"];
  const program = CliKit.withRunMode(command).pipe(
    Command.run({ version: "1.0.0" }),
    Effect.provide(CliKit.layer({ rootMarker: "pnpm-workspace.yaml" })),
  );
  // A test that watches the tool while it runs needs streams of its own, nearer than `TestCli`'s.
  return TestCli.run(
    stdio === undefined
      ? program
      : Effect.provide(program, Stdio.layerTest({ args: Effect.succeed(args), ...stdio })),
    { args },
  );
};

layer(NodeServices.layer)("Subprocess", (it) => {
  it.effect("streams tool output to stderr while the tool is still running", () =>
    Effect.gen(function* () {
      const progress = yield* Deferred.make<void>();
      const stderr = yield* Ref.make("");
      const stdout = yield* Ref.make("");
      // The child can finish only once its progress reaches the parent's stderr.
      const stdin = Deferred.await(progress).pipe(
        Effect.as(new TextEncoder().encode("continue")),
        Stream.fromEffect,
      );
      const command = ChildProcess.make(
        process.execPath,
        [
          "-e",
          `process.stdout.write("installing\\n");
           process.stdin.on("end", () => process.stderr.write("installed\\n"));
           process.stdin.resume();`,
        ],
        { stdin, stdout: "inherit" },
      );
      const cli = yield* runCli({
        tool: { command },
        stdio: {
          stdout: () => Sink.forEach((chunk) => record({ output: stdout, chunk })),
          stderr: () =>
            Sink.forEach((chunk) =>
              record({ output: stderr, chunk }).pipe(
                Effect.andThen(Deferred.succeed(progress, undefined)),
              ),
            ),
        },
      });
      yield* cli.exit;
      expect(yield* Ref.get(stderr)).toBe("installing\ninstalled\n");
      expect(yield* Ref.get(stdout)).toBe("");
      expect(JSON.parse(cli.stdout)).toEqual({ completed: true });
    }),
  );

  it.effect("names a tool that could not be started relative to the CLI's root", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const root = yield* fs.realPath(path.resolve(import.meta.dirname, "../../.."));
      const tool = "clikit-test-no-such-executable";
      const executable = path.join(root, tool);
      const cli = yield* runCli({ tool: { command: ChildProcess.make(executable) } });
      const error = yield* cli.exit.pipe(Effect.flip);
      expect(error).toMatchObject({ _tag: "ProcessNotStarted", command: executable });
      expect(cli.stderr).toContain(`ERROR\n  Failed to run ${tool}`);
    }),
  );

  it.effect("says which program isn't on the PATH, with nothing on stdout", () =>
    Effect.gen(function* () {
      const command = ChildProcess.make("clikit-test-no-such-program", ["install"]);
      const cli = yield* runCli({ tool: { command, label: "test tool" } });
      const error = yield* cli.exit.pipe(Effect.flip);
      expect(error).toMatchObject({
        _tag: "ProcessNotStarted",
        notOnPath: "clikit-test-no-such-program",
      });
      expect(cli.stderr).toBe(
        "\nERROR\n  Failed to run test tool: clikit-test-no-such-program isn't on the PATH",
      );
      expect(cli.stdout).toBe("");
    }),
  );

  it.effect.each([
    { what: "a path", command: ChildProcess.make("/no/such/program") },
    {
      what: "run in a folder that isn't there",
      command: ChildProcess.make("node", ["--version"], { cwd: "/no/such/folder" }),
    },
  ])("doesn't blame the PATH for a program that is $what", ({ command }) =>
    Effect.gen(function* () {
      const error = yield* Subprocess.output({ command }).pipe(
        Effect.flip,
        Effect.provide(Stdio.layerTest({})),
      );
      expect(error).toMatchObject({ _tag: "ProcessNotStarted" });
      expect(error).not.toHaveProperty("notOnPath");
    }),
  );

  /** A tool that prints on stderr, then is killed, as one that runs out of memory is. */
  const killed = ChildProcess.make(process.execPath, [
    "-e",
    `require("node:fs").writeSync(2, "out of memory\\n");
     process.kill(process.pid, "SIGKILL");
     setInterval(() => {}, 1000);`,
  ]);

  it.effect("names a killed tool and the signal, after its output, with nothing on stdout", () =>
    Effect.gen(function* () {
      const cli = yield* runCli({ tool: { command: killed, label: "test tool" } });
      expect(cli.code).toBe(1);
      expect(cli.stderr).toBe("out of memory\n\nERROR\n  test tool was stopped by SIGKILL");
      expect(cli.stdout).toBe("");
    }),
  );

  it.effect.each([
    { name: "run", start: Subprocess.run },
    { name: "output", start: Subprocess.output },
    { name: "outputAndExitCode", start: Subprocess.outputAndExitCode },
  ])("$name fails with ProcessKilled when a signal stops the tool", ({ start }) =>
    Effect.gen(function* () {
      const tool = { command: killed, label: "test tool" };
      const error = yield* Effect.flip(start(tool)).pipe(Effect.provide(Stdio.layerTest({})));
      expect(error).toMatchObject({
        _tag: "ProcessKilled",
        command: "test tool",
        signal: "SIGKILL",
      });
    }),
  );

  it.effect("names a tool and its non-zero exit code", () =>
    Effect.gen(function* () {
      const command = ChildProcess.make(process.execPath, ["-e", "process.exit(7)"]);
      const cli = yield* runCli({ tool: { command, label: "test tool" } });
      const error = yield* cli.exit.pipe(Effect.flip);
      expect(error).toMatchObject({ _tag: "ProcessExited", command: "test tool", exitCode: 7 });
      expect(cli.stderr).toContain("ERROR\n  test tool exited with 7");
    }),
  );

  /** A tool that writes to stdout and stderr, then exits 2. */
  const compiler = ChildProcess.make(process.execPath, [
    "-e",
    `process.stdout.write("type error\\n");
     process.stderr.write("compiler notice\\n");
     process.exitCode = 2;`,
  ]);

  it.effect("gives back a tool's stdout and its non-zero exit code", () =>
    Effect.gen(function* () {
      const report = yield* Subprocess.outputAndExitCode({ command: compiler }).pipe(
        Effect.provide(Stdio.layerTest({})),
      );
      expect(report).toEqual({ output: "type error\n", exitCode: 2 });
    }),
  );

  it.effect("forwards a tool's stderr while giving back its stdout", () =>
    Effect.gen(function* () {
      const stderr = yield* Ref.make("");
      const stdio = Stdio.layerTest({
        stderr: () => Sink.forEach((chunk) => record({ output: stderr, chunk })),
      });
      yield* Subprocess.outputAndExitCode({ command: compiler }).pipe(Effect.provide(stdio));
      expect(yield* Ref.get(stderr)).toBe("compiler notice\n");
    }),
  );

  it.effect("rejects stdout from a tool that exited non-zero", () =>
    Effect.gen(function* () {
      const command = ChildProcess.make(process.execPath, [
        "-e",
        'process.stdout.write("[]"); process.exitCode = 3;',
      ]);
      const error = yield* Subprocess.output({ command, label: "test tool" }).pipe(Effect.flip);
      expect(error).toMatchObject({ _tag: "ProcessExited", command: "test tool", exitCode: 3 });
    }),
  );
});
