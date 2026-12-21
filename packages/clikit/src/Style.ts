/**
 * Styling a command's Result text by meaning, not colour.
 *
 * One meaning per function, so a skimming eye learns it once:
 *
 * | Function     | Marks                                       | On a terminal  |
 * | ------------ | ------------------------------------------- | -------------- |
 * | `code`       | a name, path, flag or setting in a sentence | cyan           |
 * | `label`      | the file a finding is about                 | yellow         |
 * | `success`    | a check that passed                         | green          |
 * | `addition`   | a change that only adds                     | green          |
 * | `alteration` | a change to what is there                   | yellow         |
 * | `danger`     | a destructive change                        | red            |
 * | `caution`    | nothing done, or a warning                  | orange         |
 * | `info`       | what to do next                             | light blue     |
 *
 * `bold` makes text bold, styled for a meaning or not. A status tag, such as
 * `[created]`, isn't bold: it takes the meaning of what it reports, so a dry
 * run's `remove` and a real run's `[removed]` are the same red. Colours run by
 * risk: green adds, or says all is well, yellow changes, red destroys; orange
 * keeps a warning apart from a change, and light blue keeps an instruction apart
 * from a name. Orange and light blue are 256-colour codes, which current
 * terminals all show.
 *
 * Colour is decided once, from Effect's `TerminalCapabilities.canColor`. With
 * colour off, every function returns its input unchanged, so no escape code
 * reaches a pipe, a file or JSON. Errors don't use it: their messages are
 * plain text.
 *
 * @since 1.0.0
 */
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as TerminalCapabilities from "effect/cli/TerminalCapabilities";
import * as Ansi from "./internal/ansi.ts";

/**
 * What a piece of text marks, which decides how it is styled.
 *
 * @category models
 * @since 1.0.0
 */
export type Meaning =
  | "code"
  | "label"
  | "success"
  | "addition"
  | "alteration"
  | "danger"
  | "caution"
  | "info";

/**
 * One function per `Meaning`, each returning its text styled for that meaning.
 *
 * @category models
 * @since 1.0.0
 */
export type Service = { readonly [M in Meaning]: (text: string) => string } & {
  /** Makes text bold, whatever else it is styled as. */
  readonly bold: (text: string) => string;
};

/**
 * The style for this run.
 *
 * **Example** (Styling a Result line)
 *
 * ```ts
 * import * as Effect from "effect/Effect"
 * import * as Style from "@camocado/clikit/Style"
 *
 * const line = (name: string) =>
 *   Effect.map(Style.Style, (style) => `[${style.addition("Created")}] ${style.code(name)}`)
 * ```
 *
 * @category services
 * @since 1.0.0
 */
export class Style extends Context.Service<Style, Service>()("@camocado/clikit/Style") {}

const SGR: Record<Meaning, readonly [open: string, close: string]> = {
  code: [`\u001b[36m`, Ansi.NO_COLOUR],
  label: [`\u001b[33m`, Ansi.NO_COLOUR],
  success: [`\u001b[32m`, Ansi.NO_COLOUR],
  addition: [`\u001b[32m`, Ansi.NO_COLOUR],
  alteration: [`\u001b[33m`, Ansi.NO_COLOUR],
  danger: [`\u001b[31m`, Ansi.NO_COLOUR],
  caution: [`\u001b[38;5;208m`, Ansi.NO_COLOUR],
  info: [`\u001b[38;5;117m`, Ansi.NO_COLOUR],
};
const BOLD = [Ansi.BOLD, Ansi.NOT_BOLD] as const;

const wrap =
  ([open, close]: readonly [string, string], colors: boolean) =>
  (text: string): string =>
    colors ? `${open}${text}${close}` : text;

const paint = (meaning: Meaning, colors: boolean) => wrap(SGR[meaning], colors);

const make = ({ colors }: { readonly colors: boolean }): Service =>
  Style.of({
    code: paint("code", colors),
    label: paint("label", colors),
    success: paint("success", colors),
    addition: paint("addition", colors),
    alteration: paint("alteration", colors),
    danger: paint("danger", colors),
    caution: paint("caution", colors),
    info: paint("info", colors),
    bold: wrap(BOLD, colors),
  });

/**
 * The style for this run, coloured when `TerminalCapabilities.canColor` says
 * so.
 *
 * **Details**
 *
 * `CliKit.layer` provides it. Provide it directly only in a program that
 * doesn't use `CliKit.layer`, such as a test.
 *
 * @category layers
 * @since 1.0.0
 */
export const layer = TerminalCapabilities.TerminalCapabilities.pipe(
  Effect.map(({ canColor }) => make({ colors: canColor })),
  Layer.effect(Style),
);
