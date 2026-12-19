/**
 * Laying out a question's `textAfter`, which is drawn as lines of its message.
 */
import { Effect, Option, Terminal } from "effect";
import { TerminalCapabilities } from "effect/cli";

/**
 * What the lines under a question start with.
 *
 * @internal
 */
export const INDENT = "  ";

/** Turns off the bold Effect draws every line of a message in. */
const NOT_BOLD = "\u001b[22m";

/** `line` in pieces of at most `width`, broken between words; a longer word is left whole. */
const wrapped = (line: string, width: number): ReadonlyArray<string> => {
  const pieces: Array<string> = [];
  let piece = "";
  for (const word of line.split(" ")) {
    if (piece !== "" && piece.length + 1 + word.length > width) {
      pieces.push(piece);
      piece = word;
    } else {
      piece = piece === "" ? word : `${piece} ${word}`;
    }
  }
  return [...pieces, piece];
};

/**
 * `text` indented, not bold, and wrapped to the terminal; nothing for none.
 *
 * **Details**
 *
 * Effect counts the escape code as width when it works out how many rows to
 * erase, so each line leaves room for it: none then counts as two rows.
 *
 * @internal
 */
export const laidOut = Effect.fnUntraced(function* (text: string | undefined) {
  if (text === undefined) return undefined;
  // Optional, so a question needs no more than `Ask`; a CLI that prompts always has both.
  const terminal = yield* Effect.serviceOption(Terminal.Terminal);
  const capabilities = yield* Effect.serviceOption(TerminalCapabilities.TerminalCapabilities);
  const columns = Option.isSome(terminal) ? yield* terminal.value.columns : 0;
  const start = Option.exists(capabilities, ({ canColor }) => canColor)
    ? `${NOT_BOLD}${INDENT}`
    : INDENT;
  // A terminal that doesn't know its width says 0.
  const width = columns === 0 ? Infinity : columns - start.length;
  return text
    .split("\n")
    .flatMap((line) => wrapped(line, width))
    .map((line) => `${start}${line}`)
    .join("\n");
});
