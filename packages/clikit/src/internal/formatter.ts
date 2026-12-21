/**
 * Effect's own formatter, with one change for a CliKit CLI: error messages show
 * paths relative to the root. Effect prints an error's `userMessage` through
 * `formatError`, as the cause of a `UserError`, and the root's prefix is
 * stripped from that message, so a path outside the root stays absolute.
 * `MissingInput` and `CheckFailed` print the command they suggest with the
 * arguments as given.
 */
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as CliError from "effect/cli/CliError";
import * as CliOutput from "effect/cli/CliOutput";
import * as TerminalCapabilities from "effect/cli/TerminalCapabilities";
import * as CliKitError from "../CliKitError.ts";

const isMissingInput = Schema.is(CliKitError.MissingInput);
const isCheckFailed = Schema.is(CliKitError.CheckFailed);

/** `error`'s message with `prefix` stripped, except from a command it suggests. */
const withoutRoot = (error: CliError.UserError, prefix: string) => {
  const strip = (text: string) => text.replaceAll(prefix, "");
  const command = isCheckFailed(error.cause) ? error.cause.fixCommand : undefined;
  return command === undefined
    ? strip(error.message)
    : error.message.split(command).map(strip).join(command);
};

/** @internal */
export const layer = (options: { readonly root: string }) =>
  Layer.effect(
    CliOutput.Formatter,
    Effect.gen(function* () {
      const { canColor } = yield* TerminalCapabilities.TerminalCapabilities;
      const base = CliOutput.defaultFormatter({ colors: canColor });
      const prefix = `${options.root}${(yield* Path.Path).sep}`;
      return {
        ...base,
        formatError: (error) =>
          error._tag === "UserError" && !isMissingInput(error.cause)
            ? base.formatError(
                CliError.UserError.make({
                  cause: error.cause,
                  userMessage: withoutRoot(error, prefix),
                }),
              )
            : base.formatError(error),
      };
    }),
  );
