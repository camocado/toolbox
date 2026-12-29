import * as Effect from "effect/Effect";
import * as Stream from "effect/Stream";
import type * as ChildProcess from "effect/process/ChildProcess";

/** Runs `command` as a process, and gives how it ended and what it printed. */
export const runProcess = Effect.fnUntraced(function* (command: ChildProcess.Command) {
  const ran = yield* command;
  return yield* Effect.all(
    {
      status: ran.exitCode,
      stdout: ran.stdout.pipe(Stream.decodeText(), Stream.mkString),
      stderr: ran.stderr.pipe(Stream.decodeText(), Stream.mkString),
    },
    { concurrency: "unbounded" },
  );
});
