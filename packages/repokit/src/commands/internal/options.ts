import * as Argument from "effect/cli/Argument";
import * as Command from "effect/cli/Command";
import * as Flag from "effect/cli/Flag";
import * as Ask from "@camocado/clikit/Ask";

/** @internal */
export const nameArgument = Argument.String("name").pipe(
  Argument.withDescription(
    "The package's package.json name, scope included, e.g. @repo/widget (prompts when omitted)",
  ),
  Argument.optional,
  Ask.ifMissing,
);

/** @internal */
export const installFlag = Flag.Boolean("install").pipe(
  Flag.withDescription(
    "Run `vp install` afterwards to relink the repo's packages, then `vp fmt` on what changed (on by default; `--no-install` leaves both to you)",
  ),
  Flag.withDefault(true),
);

/**
 * Examples from the command path, so they stay right wherever the command is mounted.
 *
 * @internal
 */
export const examples = (
  list: ReadonlyArray<{ readonly args: string; readonly description: string }>,
) =>
  Command.withExamples(({ commandPath }) =>
    list.map(({ args, description }) => ({
      command: [...commandPath, args].filter((part) => part !== "").join(" "),
      description,
    })),
  );
