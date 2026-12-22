/**
 * `todo add <task>`: writes `todo.json` through the Draft, so `--dry-run`
 * shows what it would change and writes nothing.
 */
import * as Effect from "effect/Effect";
import * as Argument from "effect/cli/Argument";
import * as Command from "effect/cli/Command";
import * as Draft from "@camocado/clikit/Draft";
import * as DryRun from "@camocado/clikit/DryRun";
import * as Json from "@camocado/clikit/Json";
import * as Output from "@camocado/clikit/Output";
import * as Tasks from "../internal/tasks.ts";

/** The `add` command. */
export const add = Command.make(
  "add",
  { task: Argument.String("task"), dryRun: DryRun.flag },
  ({ task }) =>
    Effect.gen(function* () {
      const draft = yield* Draft.Draft;
      const file = yield* Tasks.file;
      // Reads and writes both go through the Draft: its reads see what this
      // run changed, and none of its writes happen in a dry run.
      const tasks = yield* Tasks.read(file);
      if (!(yield* draft.exists(file))) {
        yield* draft.writeFileString(file, "[]\n");
      }
      // Keeps the file's layout, and writes only when the value changes.
      yield* Json.edit(file, () => [...tasks, task]);
      // Once, last, after everything that can fail.
      return yield* draft.commit;
    }).pipe(
      Output.command({
        result: Draft.Committed,
        text: Draft.outputText,
        advice: Draft.outputAdvice,
      }),
    ),
  // The handler takes the same path with and without `--dry-run`.
).pipe(Command.withDescription("Add a task to todo.json"), DryRun.provide);
