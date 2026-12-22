/**
 * `todo rm [task]`: a command that asks, confirms, and changes a file through
 * the Draft, with an error of its own. It removes a task from the `todo.json`
 * the README's CLI writes.
 */
import * as Effect from "effect/Effect";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as Argument from "effect/cli/Argument";
import * as CliError from "effect/cli/CliError";
import * as Command from "effect/cli/Command";
import * as Ask from "@camocado/clikit/Ask";
import * as CliKit from "@camocado/clikit/CliKit";
import * as Confirmation from "@camocado/clikit/Confirmation";
import * as Draft from "@camocado/clikit/Draft";
import * as DryRun from "@camocado/clikit/DryRun";
import * as Json from "@camocado/clikit/Json";
import * as Output from "@camocado/clikit/Output";
import * as Style from "@camocado/clikit/Style";

const TypeId = "~@acme/todo/TodoRemove";

/** An error of the CLI's own. `userMessage` is what has Effect print it under `ERROR`. */
export class TaskNotFound extends Schema.TaggedError<TaskNotFound>(`${TypeId}/TaskNotFound`)(
  "TaskNotFound",
  {
    task: Schema.String,
    /** Absolute: CliKit shows it relative to the root when it prints the message. */
    path: Schema.String,
    available: Schema.Array(Schema.String),
  },
) {
  readonly [TypeId] = TypeId;

  // Plain text, and enough to act on: it says what there is to choose from.
  override get message() {
    const missing = `${this.path} has no task "${this.task}"`;
    return this.available.length === 0
      ? `${missing}, and there are none to choose from`
      : `${missing}. Available: ${this.available.join(", ")}`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

/** `todo.json` holds something other than a list of tasks. */
export class InvalidTasks extends Schema.TaggedError<InvalidTasks>(`${TypeId}/InvalidTasks`)(
  "InvalidTasks",
  { path: Schema.String },
) {
  readonly [TypeId] = TypeId;

  override get message() {
    return `${this.path} isn't a list of tasks: make it an array of strings`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

/** What `todo.json` holds. */
export const Tasks = Schema.Array(Schema.String);

/** The tasks in `file`: none when it is missing. */
const readTasks = Effect.fnUntraced(function* (file: string) {
  const draft = yield* Draft.Draft;
  // Checked first: reading a missing file fails with an error that prints as a crash.
  if (!(yield* draft.exists(file))) {
    return [];
  }
  const json = yield* Json.read(file);
  return yield* Schema.decodeUnknownEffect(Tasks)(json).pipe(
    Effect.mapError(() => InvalidTasks.make({ path: file })),
  );
});

/** What `todo rm` did: a case for each way it can end, so `--json` tells them apart. */
const RemoveResult = Schema.Union([
  Schema.TaggedStruct("Removed", { ...Draft.Committed.fields, task: Schema.String }),
  /** Declined at the confirmation: nothing was removed. */
  Schema.TaggedStruct("Aborted", { task: Schema.String }),
]).pipe(Schema.toTaggedUnion("_tag"));

const text = RemoveResult.match({
  Removed: (result) => Draft.outputText(result),
  Aborted: () =>
    Effect.map(Style.Style, (style): ReadonlyArray<string> => [
      `[${style.caution("aborted")}] nothing removed`,
    ]),
});

// Optional to Effect, since the handler asks for it. The mark goes last in the pipe.
const taskArgument = Argument.String("task").pipe(
  Argument.withDescription("The task to remove (prompts when omitted)"),
  Argument.optional,
  Ask.ifMissing,
);

export const remove = Command.make(
  "rm",
  { task: taskArgument, autoConfirm: Confirmation.flag, dryRun: DryRun.flag },
  ({ task: provided, autoConfirm }) =>
    Effect.gen(function* () {
      const path = yield* Path.Path;
      const draft = yield* Draft.Draft;
      const root = yield* CliKit.Root;
      const file = path.join(root, "todo.json");
      const tasks = yield* readTasks(file);

      const task = yield* Ask.Select({
        param: taskArgument,
        provided,
        message: "Which task?",
        choices: Effect.succeed(tasks),
        what: "tasks",
      });
      // A value given on the command line isn't checked against the choices.
      if (!tasks.includes(task)) {
        return yield* TaskNotFound.make({ task, path: file, available: tasks });
      }

      // `true` with no question under `--auto-confirm` or `--dry-run`.
      const confirmed = yield* Confirmation.confirm({
        question: Ask.Confirm,
        provided: autoConfirm,
        message: `Remove "${task}"?`,
      });
      if (!confirmed) {
        return RemoveResult.cases.Aborted.make({ task });
      }
      yield* Json.edit(file, () => tasks.filter((one) => one !== task));
      const committed = yield* draft.commit;
      return RemoveResult.cases.Removed.make({ ...committed, task });
    }).pipe(Output.command({ result: RemoveResult, text })),
).pipe(
  Command.withDescription("Remove a task from todo.json"),
  // From the command path, so they stay right wherever the command is mounted.
  Command.withExamples(({ commandPath }) => [
    {
      command: [...commandPath, "'Ship it'", "--auto-confirm"].join(" "),
      description: "Remove a task without being asked",
    },
  ]),
  DryRun.provide,
);
