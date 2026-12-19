/**
 * An example command, laid out the way a CLI on CliKit is: it returns a
 * Result, which `Output.command` prints as text, or as JSON under `--json`.
 * Replace it with something real.
 */
import * as CliKit from "@camocado/clikit/CliKit";
import * as Output from "@camocado/clikit/Output";
import { Effect, Schema } from "effect";
import { Argument, Command } from "effect/cli";

/** What the command gives back: the whole of its JSON. */
const Greeting = Schema.Struct({
  /** The greeting, such as `Hello, Ada!`. */
  greeting: Schema.String,
});
/** What the command gives back: the whole of its JSON. */
interface Greeting extends Schema.Schema.Type<typeof Greeting> {}

const text = ({ greeting }: Greeting) => Effect.succeed([greeting]);

/**
 * The root command. `CliKit.withRunMode` goes last: it adds `--json` and
 * `--no-input`.
 *
 * @internal
 */
export const cli = Command.make(
  "mycli",
  { name: Argument.String("name").pipe(Argument.withDescription("Who to greet")) },
  ({ name }) =>
    Effect.succeed({ greeting: `Hello, ${name}!` }).pipe(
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
  CliKit.withRunMode,
);
