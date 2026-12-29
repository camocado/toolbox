/**
 * `commandsAtRoot`, for the commands `vp` runs another program by, such as an
 * install or a compiler. When a signal stops that program, `vp` exits by itself,
 * with 128 and the signal's number as a shell does, so what says so is the exit
 * code. Only `vp`'s is read this way: to git, 129 is a mistake in its arguments.
 */
import * as Effect from "effect/Effect";
import * as CliKitError from "../../CliKitError.ts";
import * as CommandsAtRoot from "./commandsAtRoot.ts";

/** The signals that stop a program, by number: those that have one number on Linux and macOS. */
const SIGNALS = new Map([
  [1, "SIGHUP"],
  [2, "SIGINT"],
  [3, "SIGQUIT"],
  [4, "SIGILL"],
  [5, "SIGTRAP"],
  [6, "SIGABRT"],
  [8, "SIGFPE"],
  [9, "SIGKILL"],
  [11, "SIGSEGV"],
  [13, "SIGPIPE"],
  [14, "SIGALRM"],
  [15, "SIGTERM"],
]);

const signalOf = (exitCode: number) => SIGNALS.get(exitCode - 128);

/** `error`, or the signal its exit code stands for. */
const namingSignal = (error: CliKitError.ProcessFailed): CliKitError.ProcessFailed => {
  const signal = error._tag === "ProcessExited" ? signalOf(error.exitCode) : undefined;
  return signal === undefined
    ? error
    : CliKitError.ProcessKilled.make({ command: error.command, signal });
};

/** @internal */
export const vpCommands = Effect.map(
  CommandsAtRoot.commandsAtRoot,
  (commands): CommandsAtRoot.CommandsAtRoot => ({
    run: (command, options) => Effect.mapError(commands.run(command, options), namingSignal),
    output: (command, options) => Effect.mapError(commands.output(command, options), namingSignal),
    outputAndExitCode: Effect.fnUntraced(function* (command) {
      const ran = yield* commands.outputAndExitCode(command);
      const signal = signalOf(ran.exitCode);
      return signal === undefined
        ? ran
        : yield* CliKitError.ProcessKilled.make({
            command: CommandsAtRoot.nameOf(command),
            signal,
          });
    }),
  }),
);
