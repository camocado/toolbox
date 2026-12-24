import type * as Array from "effect/Array";
import * as Effect from "effect/Effect";
import type * as Stdio from "effect/Stdio";
import * as ChildProcess from "effect/process/ChildProcess";
import type * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import * as CliKit from "../../CliKit.ts";
import * as Subprocess from "../../Subprocess.ts";

/** A command as a person types it: the program, then its arguments. */
type Command = Array.NonEmptyReadonlyArray<string>;

interface Options {
  /** What a failure names it, for one with arguments a person needn't see; the whole of it unless given. */
  readonly label?: string;
}

/**
 * `Subprocess`, for commands run at CliKit's `Root`: what a process needs is
 * taken once, so a service's own members require nothing.
 *
 * @internal
 */
export const commandsAtRoot = Effect.gen(function* () {
  const root = yield* CliKit.Root;
  const context = yield* Effect.context<ChildProcessSpawner.ChildProcessSpawner | Stdio.Stdio>();
  const at = (command: Command, { label = command.join(" ") }: Options = {}) => {
    const [program, ...args] = command;
    return { command: ChildProcess.make(program, args, { cwd: root }), label };
  };
  return {
    /** Shows its output on stderr as it runs. */
    run: (command: Command, options?: Options) =>
      Effect.provideContext(Subprocess.run(at(command, options)), context),
    /** Gives its stdout, when it succeeds. */
    output: (command: Command, options?: Options) =>
      Effect.provideContext(Subprocess.output(at(command, options)), context),
    /** Gives its stdout and its exit code, whatever that is. */
    outputAndExitCode: (command: Command, options?: Options) =>
      Effect.provideContext(Subprocess.outputAndExitCode(at(command, options)), context),
  };
});

/** @internal */
export type CommandsAtRoot = Effect.Success<typeof commandsAtRoot>;
