import type * as Array from "effect/Array";
import * as Effect from "effect/Effect";
import type * as Stdio from "effect/Stdio";
import * as ChildProcess from "effect/process/ChildProcess";
import type * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import * as CliKit from "../../CliKit.ts";
import * as Subprocess from "../../Subprocess.ts";
import type * as PackageManager from "../PackageManager.ts";

/**
 * A command as a person types it: the program, then its arguments.
 *
 * @internal
 */
export type Command = Array.NonEmptyReadonlyArray<string>;

interface Options {
  /** What a failure names it, for one with arguments a person needn't see; `nameOf` it unless given. */
  readonly label?: string;
}

/**
 * What a failure names a command.
 *
 * @internal
 */
export const nameOf = (command: Command) => command.join(" ");

/**
 * `Subprocess`, for commands run at CliKit's `Root`: what a process needs is
 * taken once, so a service's members require nothing to run one.
 *
 * @internal
 */
export const commandsAtRoot = Effect.gen(function* () {
  const root = yield* CliKit.Root;
  const context = yield* Effect.context<ChildProcessSpawner.ChildProcessSpawner | Stdio.Stdio>();
  const toRun = (command: Command, { label = nameOf(command) }: Options = {}): Subprocess.Run => {
    const [program, ...args] = command;
    return { command: ChildProcess.make(program, args, { cwd: root }), label };
  };
  return {
    /** Shows its output on stderr as it runs. */
    run: (command: Command, options?: Options) =>
      Effect.provideContext(Subprocess.run(toRun(command, options)), context),
    /** Gives its stdout, when it succeeds. */
    output: (command: Command, options?: Options) =>
      Effect.provideContext(Subprocess.output(toRun(command, options)), context),
    /** Gives how it went, whatever its exit code. */
    outputAndExitCode: (command: Command) =>
      Subprocess.outputAndExitCode(toRun(command)).pipe(
        Effect.map((ran): PackageManager.Ran => ({ command: nameOf(command), ...ran })),
        Effect.provideContext(context),
      ),
  };
});

/** @internal */
export type CommandsAtRoot = Effect.Success<typeof commandsAtRoot>;
