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

/**
 * How a line says which of `names` it came from: `(pkg) `, padded so what
 * follows lines up whichever it is.
 *
 * @internal
 */
export const labels = (names: ReadonlyArray<string>) => {
  const width = Math.max(0, ...names.map((name) => name.length));
  return (name: string) => `(${name})`.padEnd(width + 3);
};
