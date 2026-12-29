/**
 * Runs Effect child processes with stdout reserved for the CLI's Result.
 *
 * @since 1.0.0
 */
import * as Effect from "effect/Effect";
import type * as PlatformError from "effect/PlatformError";
import * as Stdio from "effect/Stdio";
import * as Stream from "effect/Stream";
import * as ChildProcess from "effect/process/ChildProcess";
import type * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import * as CliKitError from "./CliKitError.ts";

/**
 * A tool to run, with an optional display name for errors.
 *
 * **Gotchas**
 *
 * The routing covers the tool's standard streams. For extra descriptors,
 * use caller-owned files or descriptors that keep the CLI's stdout reserved.
 *
 * @category models
 * @since 1.0.0
 */
export interface Run {
  /** An Effect child process command, with stdout and stderr routed by this module. */
  readonly command: ChildProcess.StandardCommand;
  /** Defaults to the executable name, with no arguments. */
  readonly label?: string;
}

const labelOf = ({ command, label }: Run) => label ?? command.command;

/**
 * Whether `program` didn't start because it isn't on the `PATH`. One given as a
 * path is never looked for there, and a missing `cwd` is `FileSystem`'s error.
 */
const isNotOnPath = (program: string, { reason }: PlatformError.PlatformError) =>
  reason._tag === "NotFound" && reason.module === "ChildProcess" && !/[/\\]/.test(program);

// Spawning waits for the process to start, so only a tool that didn't start fails here.
const start = (options: Run) =>
  ChildProcess.make(options.command.command, options.command.args, {
    ...options.command.options,
    stdout: "pipe",
    stderr: "pipe",
  }).pipe(
    Effect.mapError((cause) =>
      CliKitError.ProcessNotStarted.make({
        command: labelOf(options),
        ...(isNotOnPath(options.command.command, cause)
          ? { notOnPath: options.command.command }
          : {}),
        cause,
      }),
    ),
  );

/** The exit code of a tool that ended by itself. */
const exitCodeOf = ({
  command,
  status,
}: {
  readonly command: string;
  readonly status: ChildProcessSpawner.ExitStatus;
}) =>
  status._tag === "Exited"
    ? Effect.succeed(status.code)
    : Effect.fail(CliKitError.ProcessKilled.make({ command, signal: status.signal }));

const checkExitCode = ({
  command,
  exitCode,
}: {
  readonly command: string;
  readonly exitCode: number;
}) =>
  exitCode === 0 ? Effect.void : Effect.fail(CliKitError.ProcessExited.make({ command, exitCode }));

/**
 * Sends a tool's stdout and stderr to the CLI's stderr as the tool runs.
 *
 * **When to use**
 *
 * Use for a tool whose progress a person should see, such as an install.
 *
 * **Gotchas**
 *
 * Once the tool has started, a failure to read its output or to write it to
 * the CLI's stderr is a defect, not a `ProcessFailed`. The same holds for
 * `output` and `outputAndExitCode`.
 *
 * **Example** (Installing dependencies)
 *
 * ```ts
 * import * as ChildProcess from "effect/process/ChildProcess"
 * import * as Subprocess from "@camocado/clikit/Subprocess"
 *
 * const install = Subprocess.run({
 *   command: ChildProcess.make("vp", ["install"]),
 *   label: "vp install"
 * })
 * ```
 *
 * @category running
 * @since 1.0.0
 */
export const run = Effect.fn("Subprocess.run")(
  function* (options: Run) {
    const stdio = yield* Stdio.Stdio;
    const handle = yield* start(options);
    const [, status] = yield* Effect.all(
      [Stream.run(handle.all, stdio.stderr({ endOnDone: false })), handle.exitStatus],
      { concurrency: "unbounded" },
    ).pipe(Effect.orDie);
    return yield* exitCodeOf({ command: labelOf(options), status });
  },
  Effect.scoped,
  (effect, options) =>
    Effect.flatMap(effect, (exitCode) => checkExitCode({ command: labelOf(options), exitCode })),
);

/**
 * Returns the tool's stdout as UTF-8 text together with its exit code.
 *
 * **When to use**
 *
 * Use when a non-zero exit code is part of the answer, as with a compiler
 * that reports type errors on stdout. The tool's stderr goes to the CLI's
 * stderr as it runs.
 *
 * **Details**
 *
 * A tool a signal stops has no exit code, so it fails with `ProcessKilled`.
 *
 * @category running
 * @since 1.0.0
 */
export const outputAndExitCode = Effect.fn("Subprocess.outputAndExitCode")(function* (
  options: Run,
) {
  const stdio = yield* Stdio.Stdio;
  const handle = yield* start(options);
  const [output, status] = yield* Effect.all(
    [
      handle.stdout.pipe(Stream.decodeText(), Stream.mkString),
      handle.exitStatus,
      Stream.run(handle.stderr, stdio.stderr({ endOnDone: false })),
    ],
    { concurrency: "unbounded" },
  ).pipe(Effect.orDie);
  return { output, exitCode: yield* exitCodeOf({ command: labelOf(options), status }) };
}, Effect.scoped);

/**
 * Returns a successful tool's stdout as UTF-8 text.
 *
 * **When to use**
 *
 * Use when the result is only meaningful on success, as with `pnpm ls --json`.
 * The tool's stderr goes to the CLI's stderr as it runs.
 *
 * @category running
 * @since 1.0.0
 */
export const output = Effect.fn("Subprocess.output")(function* (options: Run) {
  const { output, exitCode } = yield* outputAndExitCode(options);
  yield* checkExitCode({ command: labelOf(options), exitCode });
  return output;
});
