/**
 * An example command, laid out the way a CLI on CliKit is: it returns a
 * Result, which `Output.command` prints as text, or as JSON under `--json`.
 * Replace it with something real.
 */
import * as Output from "@camocado/clikit/Output";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as Argument from "effect/cli/Argument";
import * as Command from "effect/cli/Command";

/** What the command gives back: the whole of its JSON. */
const Greeting = Schema.Struct({
  /** The greeting, such as `Hello, Ada!`. */
  greeting: Schema.String,
});
/** What the command gives back: the whole of its JSON. */
interface Greeting extends Schema.Schema.Type<typeof Greeting> {}

const text = ({ greeting }: Greeting) => Effect.succeed([greeting]);

/** The `greet` command. */
export const greet = Command.make(
  "greet",
  { name: Argument.String("name").pipe(Argument.withDescription("Who to greet")) },
  ({ name }) =>
    Effect.succeed(Greeting.make({ greeting: `Hello, ${name}!` })).pipe(
      Output.command({ result: Greeting, text }),
    ),
).pipe(
  Command.withDescription("Greet someone by name"),
  Command.withExamples(({ commandPath }) => [
    { command: [...commandPath, "Ada"].join(" "), description: "Greet Ada" },
    {
      command: [...commandPath, "Ada", "--json"].join(" "),
      description: "Give the greeting as JSON",
    },
  ]),
);
