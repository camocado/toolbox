/**
 * `todo rm [task]` asks for the task when it isn't given, confirms,
 * and then removes it through the Draft. Its Result has a case for each way it
 * can end.
 */
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as Argument from "effect/cli/Argument";
import * as CliError from "effect/cli/CliError";
import * as Command from "effect/cli/Command";
import * as Ask from "@camocado/clikit/Ask";
import * as Confirmation from "@camocado/clikit/Confirmation";
import * as Draft from "@camocado/clikit/Draft";
import * as DryRun from "@camocado/clikit/DryRun";
import * as Json from "@camocado/clikit/Json";
import * as Output from "@camocado/clikit/Output";
import * as Style from "@camocado/clikit/Style";
import * as Tasks from "../internal/tasks.ts";

const TypeId = "~@acme/todo/Remove";

/** The task given isn't in `todo.json`. */
export class TaskNotFound extends Schema.TaggedError<TaskNotFound>(`${TypeId}/TaskNotFound`)(
  "TaskNotFound",
  {
    task: Schema.String,
    path: Schema.String,
    available: Schema.Array(Schema.String),
  },
) {
  readonly [TypeId] = TypeId;

  // It names what there is to choose from.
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

/** What `todo rm` did: a case for each way it can end, so `--json` tells them apart. */
const RemoveResult = Schema.Union([
  /** Removed: what the commit changed, and the task. */
  Schema.TaggedStruct("Removed", { ...Draft.Committed.fields, task: Schema.String }),
  /** Declined at the confirmation: a success, with nothing changed. */
  Schema.TaggedStruct("Aborted", { task: Schema.String }),
]).pipe(Schema.toTaggedUnion("_tag"));
/** What `todo rm` did. */
type RemoveResult = typeof RemoveResult.Type;

const text = RemoveResult.match({
  Removed: (result) => Draft.outputText(result),
  Aborted: () =>
    Effect.map(Style.Style, (style): ReadonlyArray<string> => [
      `[${style.caution("aborted")}] nothing removed`,
    ]),
});

// Optional to Effect, since the handler asks for it: a required argument
// fails while the command line parses, before the handler can ask. The mark
// says when it is asked, and goes last in the pipe.
const taskArgument = Argument.String("task").pipe(
  Argument.withDescription("The task to remove (prompts when omitted)"),
  Argument.optional,
  Ask.ifMissing,
);

/** The `rm` command. */
export const remove = Command.make(
  "rm",
  { task: taskArgument, autoConfirm: Confirmation.flag, dryRun: DryRun.flag },
  ({ task: provided, autoConfirm }) =>
    Effect.gen(function* () {
      const draft = yield* Draft.Draft;
      const file = yield* Tasks.file;
      const tasks = yield* Tasks.read(file);

      // Asks only when the argument wasn't given, and only when someone can
      // answer. Otherwise it fails, giving the whole command to run instead.
      const task = yield* Ask.Select({
        param: taskArgument,
        provided,
        message: "Which task?",
        choices: Effect.succeed(tasks),
        what: "tasks",
      });
      // The choices hold only an answer: a value given on the command line
      // reaches the handler as it is, so check it.
      if (!tasks.includes(task)) {
        return yield* TaskNotFound.make({ task, path: file, available: tasks });
      }

      // Look first, then confirm. `true` with no question under
      // `--auto-confirm` or `--dry-run`.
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
