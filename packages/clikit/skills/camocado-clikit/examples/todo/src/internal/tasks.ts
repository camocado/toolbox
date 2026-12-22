/**
 * Reading `todo.json`, which every command shares. It is internal: the CLI
 * exports nothing, and only its commands use it.
 */
import * as Effect from "effect/Effect";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as CliError from "effect/cli/CliError";
import * as CliKit from "@camocado/clikit/CliKit";
import * as Draft from "@camocado/clikit/Draft";
import * as Json from "@camocado/clikit/Json";

// Each error's tag starts with its module's type ID, as Effect's own errors do: the
// CLI's package name, here `@acme/todo`, then the module's.
const TypeId = "~@acme/todo/Tasks";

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
export const file = Effect.gen(function* () {
  const path = yield* Path.Path;
  const root = yield* CliKit.Root;
  return path.join(root, "todo.json");
});

/** The tasks in `at`: none when it is missing. */
export const read = Effect.fnUntraced(function* (at: string) {
  const draft = yield* Draft.Draft;
  // Checked first: reading a missing file fails with Effect's `PlatformError`,
  // which has no `userMessage`, so it would print as a crash.
  if (!(yield* draft.exists(at))) {
    return [];
  }
  const json = yield* Json.read(at);
  return yield* Schema.decodeUnknownEffect(Tasks)(json).pipe(
    Effect.mapError(() => InvalidTasks.make({ path: at })),
  );
});
