/**
 * Runs a CLI in-process, as its entry point does, on a terminal a test
 * scripts, and gives back its exit code and what it showed.
 *
 * @since 1.0.0
 */
import {
  ConfigProvider,
  Console,
  Effect,
  type Exit,
  Layer,
  Path,
  Runtime,
  Sink,
  Stdio,
  Terminal,
} from "effect";
import { TerminalCapabilities } from "effect/cli";
import { TestTerminal } from "effect/testing";

/**
 * The command line of a run, and what it sees of the machine.
 *
 * @category models
 * @since 1.0.0
 */
export interface Options {
  /** The command line, after the CLI's own name. */
  readonly args: ReadonlyArray<string>;
  /**
   * The keys a person presses, queued with `TestTerminal` before the run
   * starts. Once they run out, the next question ends as on Ctrl-C, so
   * `Effect.void` cancels the first. Left out, the run has no terminal, so
   * nobody can be asked.
   */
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
  /** The text: a line without its line break, or one frame of a question, escape codes included. */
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
  /** Everything it showed, in order. */
  readonly written: ReadonlyArray<Written>;
}

/** The platform's paths, with `cwd` as the current directory. */
const pathsFrom = (cwd: string) =>
  Layer.effect(
    Path.Path,
    Effect.map(Path.Path, (path) =>
      Path.make({ ...path, resolve: (...segments) => path.resolve(cwd, ...segments) }),
    ),
  ).pipe(Layer.provide(Path.layer));

/** The exit code the process would end with, as Effect's runtime decides it. */
const codeOf = <A, E>(exit: Exit.Exit<A, E>) => {
  let code = 0;
  // `defaultTeardown` hands the code to its callback synchronously.
  Runtime.defaultTeardown(exit, (exitCode) => (code = exitCode));
  return code;
};

/**
 * Keeps what a run writes, in order. `raw` text is what reached the stream as
 * it is; a console's line reaches it with a line break.
 */
const recorder = () => {
  const written: Array<Written> = [];
  const raw = { stdout: "", stderr: "" };
  const line =
    (to: "stdout" | "stderr") =>
    (...parts: ReadonlyArray<unknown>) => {
      const text = parts.map(String).join(" ");
      raw[to] += `${text}\n`;
      written.push({ to, text });
    };
  const sink = (to: "stdout" | "stderr") => () => {
    const decoder = new TextDecoder();
    return Sink.forEach((chunk: string | Uint8Array) =>
      Effect.sync(() => {
        const text = typeof chunk === "string" ? chunk : decoder.decode(chunk, { stream: true });
        raw[to] += text;
        written.push({ to, text });
      }),
    );
  };
  return {
    written,
    line,
    sink,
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
 * `Command.run` returns, with `CliKit.layer` and the CLI's own layers.
 *
 * **Details**
 *
 * It provides the arguments, the terminal, the paths, the console and an empty
 * config. The program gets everything else it needs, such as a file system,
 * from the test, usually as `NodeServices.layer`, so a test can replace any of
 * it. A program that fails doesn't fail the run: read `code` or `exit`.
 *
 * **Gotchas**
 *
 * A platform layer provided to the program itself, as an entry point does,
 * takes the place of the terminal and arguments given here. Provide it to the
 * run instead.
 *
 * **Example** (Answering a question)
 *
 * ```ts
 * import { NodeServices } from "@effect/platform-node"
 * import * as CliKit from "@camocado/clikit/CliKit"
 * import * as TestCli from "@camocado/clikit/testing/TestCli"
 * import { Effect } from "effect"
 * import { Command } from "effect/cli"
 * import { TestTerminal } from "effect/testing"
 *
 * declare const cli: Command.Command<"toy", {}, {}, never, never>
 *
 * const program = Command.run(cli, { version: "1.0.0" }).pipe(Effect.provide(CliKit.layer()))
 *
 * const greeting = Effect.gen(function* () {
 *   const { code, stdout } = yield* TestCli.run(program, {
 *     args: ["greet"],
 *     terminal: TestTerminal.inputText("Ada\n")
 *   })
 *   return { code, stdout } // => { code: 0, stdout: "Hello, Ada!" }
 * }).pipe(Effect.provide(NodeServices.layer))
 * ```
 *
 * @category running
 * @since 1.0.0
 */
export const run = Effect.fnUntraced(function* <A, E, R>(
  program: Effect.Effect<A, E, R>,
  options: Options,
) {
  const { written, line, sink, frame, all } = recorder();
  const terminal = yield* TestTerminal.make();
  if (options.terminal !== undefined) {
    yield* Effect.provideService(options.terminal, Terminal.Terminal, terminal);
  }
  const console = yield* Console.consoleWith(Effect.succeed);
  const recording: Console.Console = {
    ...console,
    // Each to the stream Node's console writes it to.
    log: line("stdout"),
    info: line("stdout"),
    debug: line("stdout"),
    error: line("stderr"),
    warn: line("stderr"),
    trace: line("stderr"),
  };
  const machine = Layer.mergeAll(
    options.cwd === undefined ? Path.layer : pathsFrom(options.cwd),
    Layer.succeed(Terminal.Terminal, Terminal.make({ ...terminal, display: frame })),
    Stdio.layerTest({
      args: Effect.succeed(options.args),
      stdout: sink("stdout"),
      stderr: sink("stderr"),
    }),
    ConfigProvider.layer(ConfigProvider.fromUnknown({})),
    Layer.succeed(TerminalCapabilities.TerminalCapabilities, {
      canColor: options.colors ?? false,
      canAnimate: false,
      canPrompt: options.terminal !== undefined,
    }),
  );
  const exit = yield* program.pipe(
    Effect.provide(machine),
    Effect.provideService(Console.Console, recording),
    Effect.exit,
  );
  const result: Run<A, E> = {
    code: codeOf(exit),
    exit,
    stdout: all("stdout"),
    stderr: all("stderr"),
    written,
  };
  return result;
});
