import * as NodeFs from "node:fs";
import * as NodePath from "node:path";
import { NodeServices } from "@effect/platform-node";
import { expect } from "@effect/vitest";
import {
  type Cause,
  ConfigProvider,
  Console,
  Effect,
  type Exit,
  Layer,
  Option,
  Path,
  Queue,
  Runtime,
  Stdio,
  Terminal,
} from "effect";
import { Command, TerminalCapabilities } from "effect/cli";
import { TestConsole } from "effect/testing";
import * as CliKit from "@camocado/clikit/CliKit";
import * as Draft from "@camocado/clikit/Draft";
import * as Spacing from "@camocado/clikit/Spacing";

/**
 * Running a command in-process as a CLI starts, on a machine a test describes,
 * and reading what it printed.
 */

/** The file that marks the root of the directory the tests run in. */
export const ROOT_MARKER = "package.json";
/** The root CliKit finds from here with `ROOT_MARKER` as its marker: this directory. */
const root = NodeFs.realpathSync(process.cwd());
/** `relative`, from that root. */
export const at = (relative: string) => NodePath.join(root, relative);

/** What a run sees of the machine. stdin is not a terminal unless a test says so. */
export interface Machine {
  /** stdin and stdout are terminals, so a prompt can be answered. */
  readonly terminal?: boolean;
  /** The terminal's input ends at the first prompt, or after `keys`, as on Ctrl-C. */
  readonly cancelled?: boolean;
  /** The keys a person presses at the terminal's prompts, in order. */
  readonly keys?: ReadonlyArray<Terminal.UserInput>;
  /** Where the terminal records that it showed a prompt, as `prompt`. */
  readonly screen?: Array<string>;
  /** Every frame a prompt draws, as it draws it, escape codes and all. */
  readonly frames?: Array<string>;
  /** The terminal shows colour. */
  readonly colors?: boolean;
  /** The directory the run starts in. */
  readonly cwd?: string;
  /** The CLI's own spacing, given as `Spacing.layer` is; CliKit's defaults when left out. */
  readonly spacing?: Partial<Spacing.Service>;
}

/** A terminal whose input has already ended: what a prompt sees on Ctrl-C. */
const cancellingTerminal = Layer.succeed(
  Terminal.Terminal,
  Terminal.make({
    columns: Effect.succeed(80),
    rows: Effect.succeed(24),
    size: Effect.die("not used by this test"),
    readInput: Effect.gen(function* () {
      const input = yield* Queue.make<Terminal.UserInput, Cause.Done>();
      yield* Queue.end(input);
      return input;
    }),
    readLine: Effect.fail(new Terminal.QuitError({})),
    display: () => Effect.void,
  }),
);

/** A key pressed at a prompt, by its name, such as `return` or `down`. */
export const press = (name: string): Terminal.UserInput => ({
  input: Option.none(),
  key: { name, ctrl: false, meta: false, shift: false },
});

/** Text typed at a prompt, then return. */
export const type = (text: string): ReadonlyArray<Terminal.UserInput> => [
  ...Array.from(text, (char) => ({
    input: Option.some(char),
    key: { name: char, ctrl: false, meta: false, shift: false },
  })),
  press("return"),
];

/**
 * A terminal a person answers by pressing `keys`, recording each prompt it
 * shows on `screen` as one `prompt` line, however many frames it draws. Its
 * input ends after `keys` when `quits`, as on Ctrl-C.
 */
const answeringTerminal = (
  keys: ReadonlyArray<Terminal.UserInput>,
  screen: Array<string>,
  quits: boolean,
  frames: Array<string> = [],
) =>
  Layer.effect(
    Terminal.Terminal,
    Effect.gen(function* () {
      const input = yield* Queue.make<Terminal.UserInput, Cause.Done>();
      yield* Queue.offerAll(input, keys);
      if (quits) {
        yield* Queue.end(input);
      }
      return Terminal.make({
        columns: Effect.succeed(80),
        rows: Effect.succeed(24),
        size: Effect.die("not used by this test"),
        readInput: Effect.succeed(input),
        readLine: Effect.die("not used by this test"),
        display: (text) =>
          Effect.sync(() => {
            frames.push(text);
            if (screen.at(-1) !== "prompt") {
              screen.push("prompt");
            }
          }),
      });
    }),
  );

/** The platform's paths, with `cwd` as the current directory. */
const pathsFrom = (cwd: string) =>
  Layer.effect(
    Path.Path,
    Effect.map(Path.Path, (path) =>
      Path.make({ ...path, resolve: (...segments) => path.resolve(cwd, ...segments) }),
    ),
  ).pipe(Layer.provide(Path.layer));

/** Node, with `args` as the command line, on the terminal `machine` describes. */
const platform = (args: ReadonlyArray<string>, machine: Machine) =>
  Layer.mergeAll(
    NodeServices.layer,
    machine.cwd === undefined ? Layer.empty : pathsFrom(machine.cwd),
    machine.spacing === undefined ? Layer.empty : Spacing.layer(machine.spacing),
    machine.cancelled === true && machine.keys === undefined ? cancellingTerminal : Layer.empty,
    machine.keys === undefined
      ? Layer.empty
      : answeringTerminal(
          machine.keys,
          machine.screen ?? [],
          machine.cancelled === true,
          machine.frames,
        ),
    Stdio.layerTest({ args: Effect.succeed(args) }),
    ConfigProvider.layer(ConfigProvider.fromUnknown({})),
    Layer.succeed(TerminalCapabilities.TerminalCapabilities, {
      canColor: machine.colors ?? false,
      canAnimate: false,
      canPrompt: machine.terminal ?? false,
    }),
  );

/** The exit code the process would end with, as Effect's runtime decides it. */
export const exitCodeOf = <E>(exit: Exit.Exit<void, E>) => {
  let code = 0;
  // `defaultTeardown` hands the code to its callback synchronously.
  Runtime.defaultTeardown(exit, (exitCode) => (code = exitCode));
  return code;
};

/** Run `command`, as a CLI starts, on `args`; how it ended. */
export const runCliExit = <Name extends string, Input, ContextInput, E, R>(options: {
  readonly command: Command.Command<Name, Input, ContextInput, E, R>;
  readonly args: ReadonlyArray<string>;
  readonly rootMarker?: string;
  readonly machine?: Machine;
}) =>
  Command.run(CliKit.withRunMode(options.command), { version: "1.2.3" }).pipe(
    Effect.provide(
      Layer.provideMerge(
        options.rootMarker === undefined
          ? CliKit.layer()
          : CliKit.layer({
              rootMarker: options.rootMarker,
            }),
        platform(options.args, options.machine ?? {}),
      ),
    ),
    Effect.exit,
  );

/** Run `command`, as a CLI starts, on `args`; its exit code. */
export const runCli = <Name extends string, Input, ContextInput, E, R>(
  options: Parameters<typeof runCliExit<Name, Input, ContextInput, E, R>>[0],
) => Effect.map(runCliExit(options), exitCodeOf);

export const stdoutLines = Effect.map(TestConsole.logLines, (lines) => lines.map(String));
/** stdout as one string. */
export const stdout = Effect.map(stdoutLines, (lines) => lines.join("\n"));
export const stderrLines = Effect.map(TestConsole.errorLines, (lines) => lines.map(String));
/** stderr as one string. */
export const stderr = Effect.map(stderrLines, (lines) => lines.join("\n"));
/** stdout as the one JSON value `--json` prints: a test fails unless stdout is exactly one value. */
export const json = Effect.map(stdoutLines, (lines): unknown => {
  expect(lines).toHaveLength(1);
  return JSON.parse(lines[0] ?? "");
});

/**
 * Run `effect`, keeping its output as a terminal shows it: stdout and stderr
 * in the order written, each line marked with its stream.
 */
export const interleaved = Effect.fnUntraced(function* <A, E, R>(
  effect: Effect.Effect<A, E, R>,
  written: Array<string> = [],
) {
  const console = yield* Console.consoleWith(Effect.succeed);
  const recording: Console.Console = {
    ...console,
    log: (...args) => {
      written.push(`stdout ${args.join(" ")}`);
      console.log(...args);
    },
    error: (...args) => {
      written.push(`stderr ${args.join(" ")}`);
      console.error(...args);
    },
  };
  const value = yield* effect.pipe(Effect.provideService(Console.Console, recording));
  return { value, written };
});

/** What the Draft reads now, at `relative`, or `undefined` for nothing there. */
export const contentsAt = (relative: string) =>
  Effect.flatMap(Draft.Draft, (draft) =>
    Effect.flatMap(draft.exists(at(relative)), (exists) =>
      exists ? draft.readFileString(at(relative)) : Effect.undefined,
    ),
  );
