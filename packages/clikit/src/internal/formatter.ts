/**
 * Effect's own formatter, with one change for a CliKit CLI: error messages show
 * paths relative to the root. Effect prints an error's `userMessage` through
 * `formatError`, as the cause of a `UserError`, and the root's prefix is
 * stripped from that message, so a path outside the root stays absolute.
 * `MissingInput` and `CheckFailed` print the command they suggest with the
 * arguments as given.
 *
 * And the printing of an error that never reaches `Command.run`, in Effect's form.
 */
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as Runtime from "effect/Runtime";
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

/**
 * Prints `error` as `Command.run` would, for one that fails outside it, and
 * marks it printed as `Command.run` does, so `runMain` doesn't report it again.
 *
 * @internal
 */
export const printError = Effect.fnUntraced(function* (error: CliKitError.CurrentFolderDeleted) {
  const { canColor } = yield* TerminalCapabilities.TerminalCapabilities;
  const shown = CliError.UserError.make({ cause: error, userMessage: error.message });
  yield* Console.error(CliOutput.defaultFormatter({ colors: canColor }).formatError(shown));
  Object.assign(error, { [Runtime.errorReported]: false });
});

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
