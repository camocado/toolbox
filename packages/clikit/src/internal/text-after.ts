/**
 * Laying out the text around a question's answer: its `textAfter` and a switch's
 * descriptions, drawn as lines of its message, and the descriptions of a list.
 *
 * Effect measures a message to erase it, and counts escape codes as width. So
 * the message holds the lines plain, and `restyle` puts their styles in as
 * each frame is drawn.
 */
import { Effect, Option, Terminal } from "effect";
import { type Prompt as EffectPrompt, TerminalCapabilities } from "effect/cli";
import * as Style from "../Style.ts";

/**
 * What the lines under a question start with.
 *
 * @internal
 */
export const INDENT = "  ";

const ESC = "\u001b[";
const BOLD = `${ESC}1m`;
/** Ends each piece of text Effect styles, bold included. */
const RESET = `${ESC}0m`;
/** Fainter than the text around it, in whatever colour it has. */
const DIM = `${ESC}2m`;
/** Turns off dim, and the bold Effect draws every line of a message in. */
const NOT_BOLD = `${ESC}22m`;
const NO_COLOUR = `${ESC}39m`;

const codesIn = (text: string) =>
  text
    .split(ESC)
    .slice(1)
    .map((rest) => `${ESC}${rest.slice(0, rest.indexOf("m") + 1)}`);

/** `text` without the codes `Style` writes. */
const plainOf = (text: string) =>
  codesIn(text).reduce((left, code) => left.replace(code, ""), text);

/** The codes `text` leaves on, for the line it goes on to. */
const leftOn = (text: string) => {
  let colour = "";
  let bold = "";
  for (const code of codesIn(text)) {
    if (code === NOT_BOLD) bold = "";
    else if (code === BOLD) bold = code;
    else colour = code === NO_COLOUR ? "" : code;
  }
  return `${bold}${colour}`;
};

/**
 * `line` in pieces that show at most `width` characters, broken between words;
 * a longer word is left whole. A style that a break falls in goes on after it.
 */
const wrapped = (line: string, width: number): ReadonlyArray<string> => {
  const pieces: Array<string> = [];
  let piece = "";
  for (const word of line.split(" ")) {
    const longer = piece === "" ? word : `${piece} ${word}`;
    if (piece !== "" && plainOf(longer).length > width) {
      const open = leftOn(piece);
      pieces.push(open === "" ? piece : `${piece}${NOT_BOLD}${NO_COLOUR}`);
      piece = `${open}${word}`;
    } else {
      piece = longer;
    }
  }
  return [...pieces, piece];
};

/**
 * A frame with the switch between `labels` bold, so it stands out from what is
 * listed above it: the last line that shows them both.
 */
const withBoldSwitch = (frame: string, labels: ReadonlyArray<string>) => {
  const lines = frame.split("\n");
  const at = lines.findLastIndex((line) => labels.every((label) => line.includes(label)));
  const line = lines[at];
  return line === undefined
    ? frame
    : lines.with(at, `${BOLD}${line.replaceAll(RESET, `${RESET}${BOLD}`)}${NOT_BOLD}`).join("\n");
};

/** A choice as it is shown under its question. */
interface Described {
  /** What the choice is called, such as `yes`. */
  readonly label: string;
  /** What picking it does; a choice without one isn't listed. */
  readonly description?: string;
}

/**
 * Lines for a question's message, and their styles.
 *
 * @internal
 */
export interface LaidOut {
  /** The lines as the message holds them, unstyled; none when there is nothing to show. */
  readonly message: string | undefined;
  /** A frame of the prompt with those lines styled and not bold, and a switch bold. */
  readonly restyle: (frame: string) => string;
}

/**
 * What goes between a question and its answer: `text`, then a line for each of
 * `choices` that has a description, `- yes: …`. Indented and wrapped to the
 * terminal. `choices` are the sides of a switch, which is drawn bold.
 *
 * @internal
 */
export const laidOut = Effect.fnUntraced(function* (
  text: string | undefined,
  choices: ReadonlyArray<Described> = [],
) {
  // Optional, so a question needs no more than `Ask`; a CLI that prompts always has all three.
  const style = yield* Effect.serviceOption(Style.Style);
  const terminal = yield* Effect.serviceOption(Terminal.Terminal);
  const capabilities = yield* Effect.serviceOption(TerminalCapabilities.TerminalCapabilities);
  const named = Option.match(style, {
    onNone: () => (label: string) => label,
    onSome: ({ label }) => label,
  });
  /** Each line, with what its wrapped lines start with, to sit under its own text. */
  const lines = [
    ...(text === undefined ? [] : text.split("\n").map((line) => ({ line, hang: "" }))),
    ...choices.flatMap(({ label, description }) =>
      description === undefined ? [] : [{ line: `- ${named(label)}: ${description}`, hang: "  " }],
    ),
  ];
  const columns = Option.isSome(terminal) ? yield* terminal.value.columns : 0;
  // A terminal that doesn't know its width says 0.
  const width = columns === 0 ? Infinity : columns - INDENT.length;
  const styled = lines.flatMap(({ line, hang }) =>
    wrapped(line, width - hang.length).map(
      (piece, index) => `${INDENT}${index === 0 ? "" : hang}${piece}`,
    ),
  );
  const colours = Option.exists(capabilities, ({ canColor }) => canColor);
  const start = colours ? NOT_BOLD : "";
  const drawn = styled
    .map((line) => ({ plain: plainOf(line), styled: `${start}${line}` }))
    .filter(({ plain }) => plain.trim() !== "");
  return {
    message: styled.length === 0 ? undefined : styled.map(plainOf).join("\n"),
    restyle: (frame) => {
      // In order, so a line that reads like a later one isn't taken for it.
      let next = 0;
      const restyled = frame
        .split("\n")
        .map((line) => {
          const one = drawn[next];
          if (one === undefined || !line.includes(one.plain)) return line;
          next += 1;
          return line.replace(one.plain, () => one.styled);
        })
        .join("\n");
      return colours && choices.length > 0
        ? withBoldSwitch(
            restyled,
            choices.map(({ label }) => label),
          )
        : restyled;
    },
  } satisfies LaidOut;
});

/** How far apart the longest title and the descriptions are. */
const GAP = "   ";
/** What Effect puts before a title in a list, a pointer or blank, and the space it puts after. */
const POINTER = "  ";
const AFTER_TITLE = " ";

/**
 * A Select's choices with each one's description beside its title, in a column
 * and wrapped under itself, where Effect shows only the current choice's. Its
 * title is bold and its description dim, so the answers stand out. The title Effect is given holds both, plain; `restyle` puts the styles in, and
 * leaves the title alone once it is picked.
 *
 * @internal
 */
export const describedChoices = Effect.fnUntraced(function* <A>(
  choices: ReadonlyArray<EffectPrompt.SelectChoice<A>>,
) {
  const terminal = yield* Effect.serviceOption(Terminal.Terminal);
  const capabilities = yield* Effect.serviceOption(TerminalCapabilities.TerminalCapabilities);
  const columns = Option.isSome(terminal) ? yield* terminal.value.columns : 0;
  const colours = Option.exists(capabilities, ({ canColor }) => canColor);
  const titles = choices
    .filter(({ description }) => description !== undefined)
    .map(({ title }) => title.length);
  const indent = Math.max(0, ...titles) + GAP.length;
  const width =
    columns === 0 ? Infinity : Math.max(1, columns - POINTER.length - AFTER_TITLE.length - indent);
  const laid = choices.map(({ description, ...choice }) => {
    if (description === undefined) return { choice, title: choice.title, lines: [] };
    const lines = wrapped(description, width).map((piece, index) => {
      const start = index === 0 ? choice.title : "";
      // A wrapped line has no pointer before it, so it makes up the width.
      const space = `${index === 0 ? "" : POINTER}${" ".repeat(indent - start.length)}`;
      return {
        plain: `${start}${space}${plainOf(piece)}`,
        // The title is bold in how Effect draws it, and the description dim in its own styles.
        styled: colours
          ? `${start === "" ? "" : BOLD}${start}${RESET}${space}${DIM}${piece}${NOT_BOLD}`
          : `${start}${space}${piece}`,
      };
    });
    const title = choice.title;
    return {
      choice: { ...choice, title: lines.map(({ plain }) => plain).join("\n") },
      title,
      lines,
    };
  });
  const drawn = laid.flatMap(({ lines }) => lines);
  return {
    choices: laid.map(({ choice }): EffectPrompt.SelectChoice<A> => choice),
    restyle: (frame: string) => {
      // Only the frame of a picked choice ends its line.
      if (frame.endsWith("\n")) {
        const picked = laid.find(
          ({ choice, lines }) => lines.length > 0 && frame.includes(choice.title),
        );
        return picked === undefined
          ? frame
          : frame.replace(picked.choice.title, () => picked.title);
      }
      return frame
        .split("\n")
        .map((line) => {
          const one = drawn.find(({ plain }) => plainOf(line).trimEnd().endsWith(plain.trimEnd()));
          return one === undefined ? line : line.replace(one.plain, () => one.styled);
        })
        .join("\n");
    },
  };
});
