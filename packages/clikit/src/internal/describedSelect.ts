/**
 * A Select that shows every choice's description, in a column beside the
 * titles, where Effect's shows the current one's alone (ADR-0004). It draws as
 * Effect's does otherwise: the same theme, keys and paging.
 *
 * One layout gives both what is drawn and how many rows to erase, measured
 * without its styles, so a description may be styled.
 */
import * as Data from "effect/Data";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Terminal from "effect/Terminal";
import * as EffectPrompt from "effect/cli/Prompt";
import * as Ansi from "./ansi.ts";

/** How far apart the longest title and the descriptions are. */
const GAP = 3;

/** How many choices Effect's own Select shows at once. */
const PER_PAGE = 10;

const Action = Data.taggedEnum<EffectPrompt.ActionDefinition>();

/** The index of the current choice. */
type State = number;

/** @internal */
export interface Options<A> extends EffectPrompt.ThemeOptions {
  readonly message?: string | undefined;
  readonly choices: ReadonlyArray<EffectPrompt.SelectChoice<A>>;
  readonly maxPerPage?: number | undefined;
}

/** The terminal's size; one that doesn't know it says 0, and has no limit. */
const size = Effect.gen(function* () {
  const terminal = yield* Terminal.Terminal;
  const known = (length: number) => (length === 0 ? Infinity : length);
  const columns = yield* terminal.columns;
  const rows = yield* terminal.rows;
  return { columns: known(columns), rows: known(rows) };
});

const themeOf = (options: EffectPrompt.ThemeOptions) =>
  Effect.map(EffectPrompt.Theme, (theme): EffectPrompt.Theme => ({ ...theme, ...options.theme }));

const paint = (theme: EffectPrompt.Theme, text: string, ...styles: ReadonlyArray<string>) =>
  theme.colors ? `${styles.join("")}${text}${Ansi.RESET}` : Ansi.plain(text);

/** How many rows `lines` take, those wider than the terminal more than one. */
const rowsOf = (lines: ReadonlyArray<string>, columns: number) =>
  lines.reduce((rows, line) => rows + Math.max(1, Math.ceil(Ansi.width(line) / columns)), 0);

/** The question's own lines, between its two symbols; none when it has no message. */
const question = (options: {
  readonly message: string | undefined;
  readonly theme: EffectPrompt.Theme;
  /** Each symbol, with its colour. */
  readonly leading: readonly [symbol: string, colour: string];
  readonly trailing: string;
}): ReadonlyArray<string> => {
  const { message, theme, leading, trailing } = options;
  if (message === undefined) return [];
  const before = leading[0] === "" ? "" : `${paint(theme, ...leading)} `;
  const after = trailing === "" ? "" : ` ${paint(theme, trailing, theme.mutedColor)} `;
  return `${before}${message
    .split("\n")
    .map((line) => paint(theme, line, Ansi.BOLD))
    .join("\n")}${after}`.split("\n");
};

/** The lines of the choice at `index`: its title, its description beside it, and where the pointer is. */
const choiceLines = <A>(options: {
  readonly choice: EffectPrompt.SelectChoice<A>;
  readonly isCurrent: boolean;
  /** What goes before every title, an arrow where the page goes on. */
  readonly arrow: string;
  /** How wide the widest title is. */
  readonly titles: number;
  readonly theme: EffectPrompt.Theme;
  readonly columns: number;
}): ReadonlyArray<string> => {
  const { choice, isCurrent, arrow, titles, theme, columns } = options;
  const disabled = choice.disabled === true;
  const pointer = isCurrent
    ? `${paint(theme, theme.pointer, disabled ? theme.mutedColor : theme.primaryColor)}${arrow}`
    : `${arrow}${" ".repeat(Ansi.width(theme.pointer))}`;
  const styles = disabled
    ? [isCurrent ? Ansi.UNDERLINED : Ansi.STRUCK, theme.mutedColor]
    : [Ansi.BOLD, ...(isCurrent ? [Ansi.UNDERLINED, theme.primaryColor] : [])];
  const title = `${pointer}${paint(theme, choice.title, ...styles)}`;
  if (choice.description === undefined || disabled) return [title];
  const indent = Ansi.width(pointer) + titles + GAP;
  return Ansi.wrap({ text: choice.description, columns: Math.max(1, columns - indent) }).map(
    (line, index) => {
      const start = index === 0 ? title : "";
      // What ends bold in a description ends dim too, so dim goes on after it.
      const dim = paint(
        theme,
        line.replaceAll(Ansi.NOT_BOLD, `${Ansi.NOT_BOLD}${Ansi.DIM}`),
        Ansi.DIM,
      );
      return `${start}${" ".repeat(indent - Ansi.width(start))}${dim}`;
    },
  );
};

/**
 * The choices to show, from `start` to before `end`: the current one, then
 * those around it while they fit in `rows` and there are no more than `most`.
 */
const page = (options: {
  readonly heights: ReadonlyArray<number>;
  readonly current: number;
  readonly rows: number;
  readonly most: number;
}) => {
  const { heights, current, rows, most } = options;
  let start = current;
  let end = current + 1;
  let left = rows - (heights[current] ?? 0);
  const fits = (index: number) => {
    const height = heights[index];
    return height !== undefined && height <= left && end - start < most;
  };
  while (fits(end) || fits(start - 1)) {
    // One on each side in turn, so the current choice stays near the middle.
    const below = fits(end) && (!fits(start - 1) || end - current <= current - start + 1);
    left -= heights[below ? end : start - 1] ?? 0;
    if (below) end += 1;
    else start -= 1;
  }
  return { start, end };
};

/** The lines of a frame whose current choice is at `current`. */
const frame = Effect.fnUntraced(function* <A>(options: Options<A>, current: State) {
  const theme = yield* themeOf(options);
  const { columns, rows } = yield* size;
  const { choices, maxPerPage = PER_PAGE } = options;
  const asked = question({
    message: options.message,
    theme,
    leading: [theme.prefix, theme.primaryColor],
    trailing: theme.pointerSmall,
  });
  const arrows = Math.max(Ansi.width(theme.arrowUp), Ansi.width(theme.arrowDown));
  const titles = Math.max(
    ...choices
      .filter(({ description }) => description !== undefined)
      .map(({ title }) => Ansi.width(title)),
  );
  const linesOf = (choice: EffectPrompt.SelectChoice<A>, index: number, arrow = "") =>
    choiceLines({
      choice,
      isCurrent: index === current,
      arrow: arrow.padEnd(arrows),
      titles,
      theme,
      columns,
    });
  // A frame taller than the terminal scrolls its top out of reach, so it can't be erased.
  const room = Math.max(1, rows - 1 - rowsOf(asked, columns));
  const { start, end } = page({
    heights: choices.map((choice, index) => rowsOf(linesOf(choice, index), columns)),
    current,
    rows: room,
    most: maxPerPage,
  });
  const shown = choices.slice(start, end).flatMap((choice, offset) => {
    const index = start + offset;
    const above = index === start && start > 0;
    const below = index === end - 1 && end < choices.length;
    return linesOf(choice, index, above ? theme.arrowUp : below ? theme.arrowDown : "");
  });
  return [...asked, ...(end - start === 1 ? shown.slice(0, room) : shown)];
});

/** The question with the title picked, once it is answered. */
const submitted = Effect.fnUntraced(function* <A>(options: Options<A>, picked: State) {
  const theme = yield* themeOf(options);
  const asked = question({
    message: options.message,
    theme,
    leading: [theme.tick, theme.successColor],
    trailing: theme.ellipsis,
  });
  const title = paint(theme, options.choices[picked]?.title ?? "", theme.submittedColor);
  return `${asked.length === 0 ? paint(theme, theme.tick, theme.successColor) : asked.join("\n")} ${title}\n`;
});

/** What a key does, as in Effect's own Select. */
const pressed = <A>(options: Options<A>, key: string, current: State) => {
  const count = options.choices.length;
  switch (key) {
    case "k":
    case "up":
      return Action.NextFrame({ state: (current - 1 + count) % count });
    case "j":
    case "down":
    case "tab":
      return Action.NextFrame({ state: (current + 1) % count });
    case "enter":
    case "return":
      return Option.fromUndefinedOr(options.choices[current]).pipe(
        Option.filter(({ disabled }) => disabled !== true),
        Option.match({
          onNone: () => Action.Beep(),
          onSome: ({ value }) => Action.Submit({ value }),
        }),
      );
    default:
      return Action.Beep();
  }
};

/**
 * The prompt. It has one choice or more.
 *
 * @internal
 */
export const make = <A>(options: Options<A>): EffectPrompt.Prompt<A> =>
  EffectPrompt.Custom<State, A>(0, {
    render: (current, action) =>
      Action.$match(action, {
        Beep: () => Effect.succeed(Ansi.BEEP),
        NextFrame: ({ state }) =>
          Effect.map(frame(options, state), (lines) => `${Ansi.HIDE_CURSOR}${lines.join("\n")}`),
        Submit: () => submitted(options, current),
      }),
    process: ({ key }, current) => Effect.succeed(pressed(options, key.name, current)),
    clear: Effect.fnUntraced(function* (current) {
      const { columns } = yield* size;
      const lines = yield* frame(options, current);
      return Ansi.eraseRows(rowsOf(lines, columns));
    }),
  });
