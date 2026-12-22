/**
 * `todo check [--fix]`: a check with a rule `--fix` fixes and two a person has
 * to. The handler never reads the flag: it is the same with and without it.
 */
import * as Effect from "effect/Effect";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as Command from "effect/cli/Command";
import * as Check from "@camocado/clikit/Check";
import * as CliKit from "@camocado/clikit/CliKit";
import * as Draft from "@camocado/clikit/Draft";
import * as Findings from "@camocado/clikit/Findings";
import * as Json from "@camocado/clikit/Json";
import * as Output from "@camocado/clikit/Output";
import { Tasks } from "./todoRemove.ts";

const isTasks = Schema.is(Tasks);

const rules = Effect.fnUntraced(function* (file: string) {
  const draft = yield* Draft.Draft;
  const findings = yield* Findings.Findings;

  // The fix is the check: it runs every time, and there is a Finding only when it changes the file.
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
    Json.edit(file, (json) => (isTasks(json) ? [...new Set(json)] : json)),
  );

  // Reads see what the fixes above changed, written or not.
  const json = yield* Json.read(file);
  if (!isTasks(json)) {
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

export const check = Command.make("check", { fix: Check.flag }, () =>
  Effect.gen(function* () {
    const path = yield* Path.Path;
    const draft = yield* Draft.Draft;
    const root = yield* CliKit.Root;
    yield* rules(path.join(root, "todo.json"));
    // Always committed: without `--fix`, `Check.provide` has made this a dry run.
    return yield* draft.commit;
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
