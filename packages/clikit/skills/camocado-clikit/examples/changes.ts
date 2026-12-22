/**
 * Changes: `todo add <task>` writes through the Draft, and `todo check
 * [--fix]` is a Check, with a Rule `--fix` fixes and two a person has to.
 */
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as Argument from "effect/cli/Argument";
import * as Command from "effect/cli/Command";
import * as Check from "@camocado/clikit/Check";
import * as Draft from "@camocado/clikit/Draft";
import * as DryRun from "@camocado/clikit/DryRun";
import * as Findings from "@camocado/clikit/Findings";
import * as Json from "@camocado/clikit/Json";
import * as Output from "@camocado/clikit/Output";
import * as Commands from "./commands.ts";

export const add = Command.make(
  "add",
  { task: Argument.String("task"), dryRun: DryRun.flag },
  ({ task }) =>
    Effect.gen(function* () {
      const draft = yield* Draft.Draft;
      const file = yield* Commands.tasksFile;
      // Reads and writes both go through the Draft: its reads see what this
      // run changed, and none of its writes happen in a dry run.
      const tasks = yield* Commands.readTasks(file);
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

const isTasks = Schema.is(Commands.Tasks);

const rules = Effect.fnUntraced(function* () {
  const draft = yield* Draft.Draft;
  const findings = yield* Findings.Findings;
  const file = yield* Commands.tasksFile;

  // The fix is the check: it runs every time, and there is a Finding only
  // when it changes the file. Nothing tests for the problem apart from it.
  yield* findings.fix(
    "is missing",
    Effect.gen(function* () {
      if (!(yield* draft.exists(file))) {
        yield* draft.writeFileString(file, "[]\n");
      }
    }),
  );
  yield* findings.fix(
    "lists a task twice",
    // `Json.read` gives any JSON: narrow it before using it.
    Json.edit(file, (json) => (isTasks(json) ? [...new Set(json)] : json)),
  );

  // Reads see what the fixes above changed, written or not.
  const json = yield* Json.read(file);
  if (!isTasks(json)) {
    // What `--fix` can't decide: the problem says what is wrong, the fix what to do.
    return yield* findings.report({
      location: file,
      problem: "isn't a list of tasks",
      fix: Findings.manual("make it an array of strings"),
    });
  }
  if (json.some((task) => task.trim() === "")) {
    yield* findings.report({
      location: file,
      problem: "has a task that says nothing",
      fix: Findings.manual("say what it is, or remove it"),
    });
  }
});

// The handler never reads `fix`: without it, `Check.provide` makes the run a dry run.
export const check = Command.make("check", { fix: Check.flag }, () =>
  Effect.gen(function* () {
    yield* rules();
    // Always committed, so the Result lists what `--fix` changes, or would.
    return yield* (yield* Draft.Draft).commit;
  }).pipe(
    // Before `Output.command`, so a run that finds something fails and prints no Result.
    Check.failOnFindings,
    Output.command({ result: Draft.Committed, text: Draft.outputText }),
  ),
).pipe(
  Command.withDescription("Check todo.json"),
  Command.withExamples(({ commandPath }) => [
    { command: commandPath.join(" "), description: "List what is wrong, and change nothing" },
    { command: [...commandPath, "--fix"].join(" "), description: "Fix what can be fixed" },
  ]),
  Check.provide,
);
