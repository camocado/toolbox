/**
 * The terminal's escape codes, for what CliKit draws itself, and measuring and
 * wrapping text that holds them. Effect keeps its own internal.
 */
const ESC = "\u001b";

/** @internal */
export const RESET = `${ESC}[0m`;
/** @internal */
export const BOLD = `${ESC}[1m`;
/** @internal */
export const DIM = `${ESC}[2m`;
/** @internal */
export const UNDERLINED = `${ESC}[4m`;
/** @internal */
export const STRUCK = `${ESC}[9m`;
/**
 * Ends bold, and dim with it.
 *
 * @internal
 */
export const NOT_BOLD = `${ESC}[22m`;
/** @internal */
export const NO_COLOUR = `${ESC}[39m`;
/** @internal */
export const BEEP = "\u0007";
/** @internal */
export const HIDE_CURSOR = `${ESC}[?25l`;

const ERASE_LINE = `${ESC}[2K`;
const UP = `${ESC}[1A`;
const TO_START = `${ESC}[G`;

/**
 * Erases the line the cursor is on and those above it, `rows` in all.
 *
 * @internal
 */
export const eraseRows = (rows: number) =>
  `${Array.from({ length: rows }, () => ERASE_LINE).join(UP)}${TO_START}`;

/** A code that styles text, as opposed to one that moves the cursor. */
const STYLE = new RegExp(`${ESC}\\[[0-9;]*m`, "g");

/**
 * `text` without its styles.
 *
 * @internal
 */
export const plain = (text: string) => text.replace(STYLE, "");

/** East Asian characters and emoji, which a terminal draws two columns wide. */
const WIDE =
  /[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe6f\uff00-\uff60\uffe0-\uffe6]|\p{Emoji_Presentation}|[\u{20000}-\u{3fffd}]/u;
const graphemes = new Intl.Segmenter();

/**
 * How many columns `text` takes on a terminal.
 *
 * @internal
 */
export const width = (text: string) =>
  Array.from(graphemes.segment(plain(text))).reduce(
    (columns, { segment }) => columns + (WIDE.test(segment) ? 2 : 1),
    0,
  );

/** The styles `text` leaves on, for the line it goes on to. */
const leftOn = (text: string) => {
  let colour = "";
  let bold = "";
  for (const code of text.match(STYLE) ?? []) {
    if (code === NOT_BOLD) bold = "";
    else if (code === BOLD) bold = code;
    else colour = code === NO_COLOUR ? "" : code;
  }
  return `${bold}${colour}`;
};

/**
 * `text` in lines of at most `columns`, broken at its own line breaks and
 * between words; a longer word is left whole. A style a break falls in goes on
 * after it, so whoever draws a line resets it at the end.
 *
 * @internal
 */
export const wrap = (options: {
  readonly text: string;
  readonly columns: number;
}): ReadonlyArray<string> => {
  const { text, columns } = options;
  const lines: Array<string> = [];
  let open = "";
  for (const paragraph of text.split("\n")) {
    let line = open;
    let isEmpty = true;
    for (const word of paragraph.split(" ")) {
      const longer = isEmpty ? `${line}${word}` : `${line} ${word}`;
      if (!isEmpty && width(longer) > columns) {
        lines.push(line);
        line = `${leftOn(line)}${word}`;
      } else {
        line = longer;
      }
      isEmpty = false;
    }
    lines.push(line);
    open = leftOn(line);
  }
  return lines;
};
