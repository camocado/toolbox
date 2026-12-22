/**
 * `todo list`: reads `todo.json` and returns a Result, with Advice after it.
 */
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as Command from "effect/cli/Command";
import * as Output from "@camocado/clikit/Output";
import * as Style from "@camocado/clikit/Style";
import * as Tasks from "../internal/tasks.ts";

/** What `todo list` gives back: `--json` prints it as it is. */
const ListResult = Schema.Struct({
  /** Every task in `todo.json`, in order. */
  tasks: Tasks.Tasks,
});
/** What `todo list` gives back: `--json` prints it as it is. */
interface ListResult extends Schema.Schema.Type<typeof ListResult> {}

/** The `list` command. */
export const list = Command.make("list", {}, () =>
  Effect.gen(function* () {
    // The handler returns its Result and prints nothing: a `Console.log` here
    // would put text on stdout, where `--json` promises one JSON value.
    const file = yield* Tasks.file;
    const tasks = yield* Tasks.read(file);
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
