/**
 * Runs a CLI in-process, as its entry point does, on a terminal a test
 * scripts, and gives back its exit code and what it showed.
 *
 * @since 1.0.0
 */
import * as ConfigProvider from "effect/ConfigProvider";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import type * as Exit from "effect/Exit";
import * as Formatter from "effect/Formatter";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as Runtime from "effect/Runtime";
import * as Sink from "effect/Sink";
import * as Stdio from "effect/Stdio";
import * as Terminal from "effect/Terminal";
import * as TerminalCapabilities from "effect/cli/TerminalCapabilities";
import * as TestTerminal from "effect/testing/TestTerminal";

/**
 * The command line of a run, and what it sees of the machine.
 *
 * @category models
 * @since 1.0.0
 */
export interface Options {
  /** The command line, after the CLI's own name. */
  readonly args: ReadonlyArray<string>;
  /** The keys a person presses, queued with `TestTerminal`; nobody can be asked when left out. */
  readonly terminal?: Effect.Effect<unknown, never, Terminal.Terminal>;
  /** The directory the run starts in; the process's own when left out. */
  readonly cwd?: string;
  /** Whether the terminal shows colour; it doesn't when left out. */
  readonly colors?: boolean;
}

/**
 * One piece of what a run showed.
 *
 * @category models
 * @since 1.0.0
 */
export interface Written {
  /** Where it went: `terminal` is what a question draws. */
  readonly to: "stdout" | "stderr" | "terminal";
  /** The text of one print, without its last line break, or one frame of a question, escape codes included. */
  readonly text: string;
}

/**
 * How a run ended, and what it showed.
 *
 * @category models
 * @since 1.0.0
 */
export interface Run<A, E> {
  /** The exit code the process would end with. */
  readonly code: number;
  /** How the program ended, for a test that reads its error or defect. */
  readonly exit: Exit.Exit<A, E>;
  /** What it printed to stdout, without the last line break, unless that is all there is. */
  readonly stdout: string;
  /** What it printed to stderr, without the last line break, unless that is all there is. */
  readonly stderr: string;
  /** What its questions drew, frame by frame, escape codes included. */
  readonly frames: ReadonlyArray<string>;
  /** Everything it showed, in order. */
  readonly written: ReadonlyArray<Written>;
}

/** The platform's paths, with `cwd` as the current directory. */
const pathsFrom = (cwd: string) =>
  Path.Path.pipe(
    Effect.map((path) =>
      Path.make({ ...path, resolve: (...segments) => path.resolve(cwd, ...segments) }),
    ),
    Layer.effect(Path.Path),
    Layer.provide(Path.layer),
  );

/** The exit code the process would end with, as Effect's runtime decides it. */
const codeOf = <A, E>(exit: Exit.Exit<A, E>) => {
  let code = 0;
  // `defaultTeardown` hands the code to its callback synchronously.
  Runtime.defaultTeardown(exit, (exitCode) => (code = exitCode));
  return code;
};

/** Keeps what a run shows, in order; `console` is the one its own methods are added to. */
const recorder = (console: Console.Console) => {
  const written: Array<Written> = [];
  const raw = { stdout: "", stderr: "" };
  const write = (to: "stdout" | "stderr", text: string) => {
    raw[to] += text;
    written.push({ to, text: text.replace(/\n$/, "") });
  };
  const line =
    (to: "stdout" | "stderr") =>
    (...values: ReadonlyArray<unknown>) => {
      const shown = values.map((value) =>
        typeof value === "string" ? value : Formatter.format(value),
      );
      write(to, `${shown.join(" ")}\n`);
    };
  const sink = (to: "stdout" | "stderr") => () => {
    const decoder = new TextDecoder();
    return Sink.forEach((chunk: string | Uint8Array) =>
      Effect.sync(() =>
        write(to, typeof chunk === "string" ? chunk : decoder.decode(chunk, { stream: true })),
      ),
    );
  };
  const [out, err] = [line("stdout"), line("stderr")];
  const recording: Console.Console = {
    ...console,
    log: out,
    info: out,
    debug: out,
    dir: (item) => out(item),
    dirxml: out,
    table: (data) => out(data),
    group: out,
    groupCollapsed: out,
    error: err,
    warn: err,
    trace: err,
    assert: (condition, ...values) => {
      if (!condition) {
        err(values.length === 0 ? "Assertion failed" : "Assertion failed:", ...values);
      }
    },
  };
  return {
    written,
    sink,
    console: recording,
    frame: (text: string) => Effect.sync(() => void written.push({ to: "terminal", text })),
    // A lone line break stays: it is a blank line, not nothing.
    all: (to: "stdout" | "stderr") => (raw[to] === "\n" ? "\n" : raw[to].replace(/\n$/, "")),
  };
};

/**
 * Runs a CLI's program on `args`, and gives back how it ended and what it
 * showed.
 *
 * **When to use**
 *
 * Give it what the CLI's entry point runs, short of the platform: the program
 * `Command.run` returns for a root command with `CliKit.withRunMode`, with
 * `CliKit.layer` and the CLI's own layers.
 *
 * **Details**
 *
 * The keys in `terminal` are queued before the run starts. Once they run out,
 * the next question ends as on Ctrl-C, so `Effect.void` cancels the first.
 *
 * It provides the arguments, the terminal, the paths, the console and an empty
 * config. The program gets everything else it needs, such as a file system,
 * from the test, usually as `NodeServices.layer`, so a test can replace any of
 * it. A program that fails doesn't fail the run: read `code` or `exit`.
 *
 * **Gotchas**
 *
 * A platform layer provided to the program itself, as an entry point does,
 * takes the place of the terminal and arguments given here. Give it to the block
 * of tests instead, or to the run.
 *
 * A value printed that isn't text reads as Effect's `Formatter` shows it, on any
 * platform, so a table isn't laid out, a group isn't indented and `%s` isn't
 * filled in. Counts and timers go to the console around the run.
 *
 * **Example** (Answering a question)
 *
 * ```ts
 * import * as NodeServices from "@effect/platform-node/NodeServices"
 * import * as CliKit from "@camocado/clikit/CliKit"
 * import * as TestCli from "@camocado/clikit/testing/TestCli"
 * import { expect, layer } from "@effect/vitest"
 * import * as Effect from "effect/Effect"
 * import * as Command from "effect/cli/Command"
 * import * as TestTerminal from "effect/testing/TestTerminal"
 *
 * declare const cli: Command.Command<"toy", {}, {}, never, never>
 *
 * const program = Command.run(cli, { version: "1.0.0" }).pipe(Effect.provide(CliKit.layer()))
 *
 * layer(NodeServices.layer)("toy", (it) => {
 *   it.effect("greets by the name it is given", () =>
 *     Effect.gen(function* () {
 *       const { code, stdout } = yield* TestCli.run(program, {
 *         args: ["greet"],
 *         terminal: TestTerminal.inputText("Ada\n")
 *       })
 *       expect(code).toBe(0)
 *       expect(stdout).toBe("Hello, Ada!")
 *     })
 *   )
 * })
 * ```
 *
 * @category running
 * @since 1.0.0
 */
export const run = Effect.fnUntraced(function* <A, E, R>(
  program: Effect.Effect<A, E, R>,
  options: Options,
) {
  const around = yield* Console.Console;
  const { written, sink, console, frame, all } = recorder(around);
  const atTerminal = options.terminal !== undefined;
  const terminal = yield* TestTerminal.make();
  if (options.terminal !== undefined) {
    yield* Effect.provideService(options.terminal, Terminal.Terminal, terminal);
  }
  const machine = Layer.mergeAll(
    options.cwd === undefined ? Path.layer : pathsFrom(options.cwd),
    Layer.succeed(Terminal.Terminal, Terminal.make({ ...terminal, display: frame })),
    Stdio.layerTest({
      args: Effect.succeed(options.args),
      stdout: sink("stdout"),
      stderr: sink("stderr"),
      stdinIsTerminal: Effect.succeed(atTerminal),
      stdoutIsTerminal: Effect.succeed(atTerminal),
      stderrIsTerminal: Effect.succeed(atTerminal),
    }),
    ConfigProvider.layer(ConfigProvider.fromUnknown({})),
    Layer.succeed(TerminalCapabilities.TerminalCapabilities, {
      canColor: options.colors ?? false,
      canAnimate: false,
      canPrompt: atTerminal,
    }),
  );
  const exit = yield* program.pipe(
    // oxlint-disable-next-line effecttsgo/strict-effect-provide -- `run` is where the program starts, as at a `bin.ts`, given the machine the test describes
    Effect.provide(machine),
    Effect.provideService(Console.Console, console),
    Effect.exit,
  );
  const ended: Run<A, E> = {
    code: codeOf(exit),
    exit,
    stdout: all("stdout"),
    stderr: all("stderr"),
    frames: written.filter(({ to }) => to === "terminal").map(({ text }) => text),
    written,
  };
  return ended;
});
