/**
 * Commands: `todo list`, which reads `todo.json` and returns a Result, with an
 * error of the CLI's own and Advice after the Result. The other examples share
 * its `Tasks` and `readTasks`.
 */
import * as Effect from "effect/Effect";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as CliError from "effect/cli/CliError";
import * as Command from "effect/cli/Command";
import * as CliKit from "@camocado/clikit/CliKit";
import * as Draft from "@camocado/clikit/Draft";
import * as Json from "@camocado/clikit/Json";
import * as Output from "@camocado/clikit/Output";
import * as Style from "@camocado/clikit/Style";

// Each error's tag starts with its module's type ID, as Effect's own errors do.
const TypeId = "~@acme/todo/Commands";

/** `todo.json` holds something other than a list of tasks. */
export class InvalidTasks extends Schema.TaggedError<InvalidTasks>(`${TypeId}/InvalidTasks`)(
  "InvalidTasks",
  {
    /** Absolute: CliKit shows it from the Root when it prints the message. */
    path: Schema.String,
  },
) {
  readonly [TypeId] = TypeId;

  // Plain text, never styled, and enough to act on alone.
  override get message() {
    return `${this.path} isn't a list of tasks: make it an array of strings`;
  }
  // Without it, Effect prints the error as a crash, with a stack trace.
  override get [CliError.userMessage]() {
    return this.message;
  }
}

/** What `todo.json` holds. */
export const Tasks = Schema.Array(Schema.String);

/** `todo.json` in the Root, absolute. */
export const tasksFile = Effect.gen(function* () {
  const path = yield* Path.Path;
  const root = yield* CliKit.Root;
  return path.join(root, "todo.json");
});

/** The tasks in `file`: none when it is missing. */
export const readTasks = Effect.fnUntraced(function* (file: string) {
  const draft = yield* Draft.Draft;
  // Checked first: reading a missing file fails with Effect's `PlatformError`,
  // which has no `userMessage`, so it would print as a crash.
  if (!(yield* draft.exists(file))) {
    return [];
  }
  const json = yield* Json.read(file);
  return yield* Schema.decodeUnknownEffect(Tasks)(json).pipe(
    Effect.mapError(() => InvalidTasks.make({ path: file })),
  );
});

/** What `todo list` gives back: `--json` prints it as it is. */
const ListResult = Schema.Struct({ tasks: Tasks });

export const list = Command.make("list", {}, () =>
  Effect.gen(function* () {
    // The handler returns its Result and prints nothing: a `Console.log` here
    // would put text on stdout, where `--json` promises one JSON value.
    const file = yield* tasksFile;
    const tasks = yield* readTasks(file);
    return ListResult.make({ tasks });
  }).pipe(
    Output.command({
      result: ListResult,
      // The Result as text, styled by what each piece means.
      text: ({ tasks }) =>
        Effect.map(Style.Style, (style) => tasks.map((task) => `- ${style.label(task)}`)),
      // What to do next goes to stderr, after the Result, under `--json` too.
      advice: ({ tasks }) =>
        Effect.map(Style.Style, (style) =>
          tasks.length === 0
            ? [`[${style.info("next")}] add one: ${style.code("todo add <task>")}`]
            : [],
        ),
    }),
  ),
).pipe(Command.withDescription("List the tasks in todo.json"));
