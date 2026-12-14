import { Context } from "effect";

/**
 * The check being run, in a command that runs several: `Check.named` sets it,
 * and each Finding takes it.
 *
 * @internal
 */
export const CheckName = Context.Reference<string | undefined>(
  "@camocado/clikit/internal/check-name/CheckName",
  { defaultValue: () => undefined },
);
