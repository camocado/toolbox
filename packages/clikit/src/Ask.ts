/**
 * Asking the person running the CLI for a value, the only way a command
 * prompts (ADR-0001).
 *
 * Each question runs one of Effect's prompts and is named for it:
 * `Ask.String`, `Ask.Select`, `Ask.MultiSelect` and `Ask.Toggle`, with
 * `Ask.Prompt` for any other. Confirming before acting has three, from the
 * most convenient to the strictest: `Ask.Confirm`, `Ask.ConfirmToggle` and
 * `Ask.ConfirmTyped`. A value given on the command line is returned without
 * asking. Otherwise the question is asked when someone can answer,
 * and when nobody can, it fails with `MissingInput`, naming the parameter
 * that answers it and the whole command to run instead.
 *
 * Every question names that parameter as `param`: the `Flag` or `Argument`
 * the command declares, spelled `--tag` or `<name>` in a refusal, and marked
 * with when the command asks for it: `Ask.ifMissing`, whenever it wasn't
 * given, or `Ask.conditionally`, only in some runs. A question takes only a
 * marked parameter, and a refusal names every `ifMissing` one still missing.
 * A quit at a prompt (Ctrl-C, or the end of input) interrupts the run, which
 * exits 130.
 *
 * Asking needs the CLI's `CommandTree`, which `CliKit.withRunMode` provides:
 * a command that asks doesn't compile until the root command has it.
 *
 * @since 1.0.0
 */
import { Context, Effect, Option } from "effect";
import { CliError, type Command, Param, Prompt as EffectPrompt } from "effect/cli";
import * as CliKitError from "./CliKitError.ts";
import * as Style from "./Style.ts";
import * as CommandToRun from "./internal/command-to-run.ts";
import * as TextAfter from "./internal/text-after.ts";

/**
 * The root command, with the run mode's flags, as `CliKit.withRunMode` gives
 * it to every handler.
 *
 * **Details**
 *
 * Effect hands a handler only its own input, so the command to run instead is
 * read from the whole tree. A command never reads it itself: `Ask` does,
 * when nobody can answer a question. Every question requires it, on purpose:
 * a CLI whose commands ask doesn't compile until `withRunMode` provides it.
 *
 * @effect-leakable-service
 *
 * @category services
 * @since 1.0.0
 */
export class CommandTree extends Context.Service<CommandTree, Command.Command.Any>()(
  "@camocado/clikit/Ask/CommandTree",
) {}

const AskedTypeId: "~@camocado/clikit/Ask/Asked" = "~@camocado/clikit/Ask/Asked";

/**
 * A flag or argument marked with when its command asks for it, by
 * `Ask.ifMissing` or `Ask.conditionally`. Every question takes only a marked
 * parameter, so one asked without a mark doesn't compile.
 *
 * @category models
 * @since 1.0.0
 */
export interface Asked {
  readonly [AskedTypeId]: typeof AskedTypeId;
}

/**
 * Marks `self` with `when` for the command to run, which reads it from the
 * annotation, and as `Asked` in its type.
 */
const marked = <Kind extends Param.ParamKind, A>(
  self: Param.Param<Kind, A>,
  when: CommandToRun.AskWhen,
): Param.Param<Kind, A> & Asked => {
  const asked: Asked = { [AskedTypeId]: AskedTypeId };
  return Object.assign(Param.annotate(self, CommandToRun.AskWhen, when), asked);
};

/**
 * Marks a flag or argument its command asks for whenever it wasn't given.
 *
 * **When to use**
 *
 * For a value every run of the command needs, such as `pkg add`'s kind.
 * For one only some runs need, use `Ask.conditionally`.
 *
 * **Details**
 *
 * The mark doesn't ask: a question in the handler does, and takes only a
 * marked parameter. Since every run would ask for it, the command to run
 * instead names it as a placeholder whenever it is missing, so one refusal
 * lists everything still needed.
 *
 * **Gotchas**
 *
 * Goes last in the pipe: Effect's own combinators after it would drop the
 * mark from the type.
 *
 * **Example** (A flag every run needs)
 *
 * ```ts
 * import { Flag } from "effect/cli"
 * import * as Ask from "@camocado/clikit/Ask"
 *
 * const template = Flag.String("template").pipe(Flag.optional, Ask.ifMissing)
 * ```
 *
 * @category combinators
 * @since 1.0.0
 */
export const ifMissing = <Kind extends Param.ParamKind, A>(
  self: Param.Param<Kind, A>,
): Param.Param<Kind, A> & Asked => marked(self, "ifMissing");

/**
 * Marks a flag or argument its command asks for only in some runs, as its
 * handler decides, such as only when an earlier answer calls for it.
 *
 * **When to use**
 *
 * For a value only some runs need, such as a registry, asked only when a
 * package is published. For one every run needs, use `Ask.ifMissing`.
 *
 * **Details**
 *
 * The mark doesn't ask: a question in the handler does, and takes only a
 * marked parameter. Since a run may never ask for it, the command to run
 * instead names it only when it is the one asked.
 *
 * **Gotchas**
 *
 * Goes last in the pipe: Effect's own combinators after it would drop the
 * mark from the type.
 *
 * **Example** (A flag only some runs need)
 *
 * ```ts
 * import { Flag } from "effect/cli"
 * import * as Ask from "@camocado/clikit/Ask"
 *
 * const registry = Flag.String("registry").pipe(Flag.optional, Ask.conditionally)
 * ```
 *
 * @category combinators
 * @since 1.0.0
 */
export const conditionally = <Kind extends Param.ParamKind, A>(
  self: Param.Param<Kind, A>,
): Param.Param<Kind, A> & Asked => marked(self, "conditionally");

/**
 * The options of `Ask.Prompt`: any Effect prompt, and the parameter that
 * answers it.
 *
 * @category models
 * @since 1.0.0
 */
export interface PromptOptions<A> {
  /** The prompt to ask. */
  readonly prompt: EffectPrompt.Prompt<A>;
  /**
   * The flag or argument that answers it, as the command declares it. It has
   * one name, and the command being run has it: either failing is a defect.
   */
  readonly param: Param.Any & Asked;
  /** Text above the question, shown only when it is asked, such as a list of what it is about. */
  readonly textBefore?: string;
}

/**
 * The shape of the `Ask` service.
 *
 * @category models
 * @since 1.0.0
 */
export interface Service {
  /**
   * Dies when `param` hasn't one name or the command being run lacks it, as
   * `ask` would, for a question to check before it does anything else.
   */
  readonly check: (param: Param.Any & Asked) => Effect.Effect<void, never, CommandTree>;
  /**
   * Ask `prompt` when someone can answer; otherwise fail with `MissingInput`,
   * listing `available` for a choice.
   */
  readonly ask: <A>(
    options: PromptOptions<A> & {
      readonly available?: ReadonlyArray<string>;
      /** Puts in the styles of a frame, whose rows Effect counts without them. */
      readonly restyle?: (frame: string) => string;
    },
  ) => Effect.Effect<A, CliKitError.MissingInput, CommandTree>;
}

/**
 * What asks: at a terminal, or by failing with `MissingInput` when nobody can
 * answer. `CliKit.layer` provides the one that fits the run.
 *
 * **When to use**
 *
 * Ask through the questions, from `Ask.String` to `Ask.Prompt`; a command
 * never reads the service itself. A test can provide its own.
 *
 * @category services
 * @since 1.0.0
 */
export class Ask extends Context.Service<Ask, Service>()("@camocado/clikit/Ask") {}

/**
 * Asks any Effect prompt, answered by `param`.
 *
 * **When to use**
 *
 * Use for a prompt the other questions don't cover, or for a value the
 * command has already looked for itself.
 *
 * **Example** (Asking for a number)
 *
 * ```ts
 * import { Flag, Prompt as EffectPrompt } from "effect/cli"
 * import * as Ask from "@camocado/clikit/Ask"
 *
 * const port = Flag.Int("port").pipe(Flag.optional, Ask.ifMissing)
 *
 * const chosen = Ask.Prompt({
 *   prompt: EffectPrompt.Int({ message: "Port?" }),
 *   param: port
 * })
 * ```
 *
 * @category constructors
 * @since 1.0.0
 */
export const Prompt = Effect.fn("Ask.Prompt")(function* <A>(options: PromptOptions<A>) {
  const ask = yield* Ask;
  return yield* ask.ask(options);
});

/**
 * What every question but `Ask.Prompt` takes: the parameter that answers it,
 * and what that parameter parsed as an `A`.
 *
 * @category models
 * @since 1.0.0
 */
export interface Answering<A> {
  /** The flag or argument that answers it, as the command declares it, marked. */
  readonly param: Param.Param<Param.ParamKind, A> & Asked;
  /** What `param` parsed from the command line, given or not. */
  readonly provided: A;
  /** Text above the question, shown only when it is asked, such as a list of what it is about. */
  readonly textBefore?: string;
  /**
   * Text below the question and above its answer, shown only when it is asked,
   * such as a note on answering. It is indented and wrapped to the terminal,
   * and may be styled with `Style`.
   */
  readonly textAfter?: string;
}

/**
 * The options of `Ask.String`: Effect's `Prompt.String` options, answered by
 * an optional text parameter.
 *
 * @category models
 * @since 1.0.0
 */
export interface StringOptions extends Answering<Option.Option<string>>, EffectPrompt.TextOptions {}

/**
 * One side of a switch: its label, and what picking it does, which is listed
 * under the question as `- yes: …`. The description may be styled with `Style`,
 * such as a command as `code`.
 *
 * @category models
 * @since 1.0.0
 */
export interface SwitchSide {
  /** What the side is called, such as `yes`. */
  readonly label: string;
  /** What picking it does; a side without one isn't listed. */
  readonly description?: string;
}

/** A side as given, its label alone or with a description, or else labelled `label`. */
const sideOf = (given: string | SwitchSide | undefined, label: string): SwitchSide =>
  typeof given === "string" ? { label: given } : (given ?? { label });

/** What `Ask` adds to a question's prompt, as `PromptOptions` takes it. */
const answeredBy = (
  options: { readonly param: Param.Any & Asked; readonly textBefore?: string },
  after: TextAfter.LaidOut,
) => ({
  param: options.param,
  ...(options.textBefore === undefined ? {} : { textBefore: options.textBefore }),
  restyle: after.restyle,
});

/** `given`'s value when there is one, and otherwise `prompt` asked, `after` drawn in it. */
const givenOrAsked = Effect.fnUntraced(function* <A>(
  given: Option.Option<A>,
  options: { readonly param: Param.Any & Asked; readonly textBefore?: string },
  after: TextAfter.LaidOut,
  prompt: () => EffectPrompt.Prompt<A>,
) {
  if (Option.isSome(given)) {
    return given.value;
  }
  const ask = yield* Ask;
  return yield* ask.ask({ prompt: prompt(), ...answeredBy(options, after) });
});

/**
 * Effect's own options for a question's prompt: all but what `Ask` adds, with
 * `after`, its `textAfter` and its sides' descriptions laid out, as lines of the message, which Effect
 * draws again with it.
 */
const effectOptions = <
  T extends {
    readonly param: unknown;
    readonly provided: unknown;
    /** A Select may have none, and then shows only its choices. */
    readonly message?: string | undefined;
    readonly textBefore?: unknown;
    readonly textAfter?: string | undefined;
    readonly what?: unknown;
    readonly choices?: unknown;
  },
>(
  options: T,
  after: TextAfter.LaidOut,
) => {
  const {
    param: _param,
    provided: _provided,
    textBefore: _textBefore,
    textAfter: _textAfter,
    what: _what,
    choices: _choices,
    ...effect
  } = options;
  // A list of choices starts on its own line already; any other answer is put on one.
  const end = "choices" in options ? "" : `\n${TextAfter.INDENT.slice(1)}`;
  return after.message === undefined
    ? effect
    : {
        ...effect,
        message: `${options.message === undefined ? "" : `${options.message}\n`}${after.message}${end}`,
      };
};

/**
 * Returns a text parameter's value when it was given, and otherwise asks for
 * it at Effect's `Prompt.String`.
 *
 * **Details**
 *
 * A `validate` failure shows its sentence and asks again. When nobody can
 * answer, it fails with `MissingInput`.
 *
 * **Example** (Asking for a missing name)
 *
 * ```ts
 * import { Option } from "effect"
 * import { Argument } from "effect/cli"
 * import * as Ask from "@camocado/clikit/Ask"
 *
 * const nameArgument = Argument.String("name").pipe(Argument.optional, Ask.ifMissing)
 *
 * declare const given: Option.Option<string>
 *
 * const name = Ask.String({ param: nameArgument, provided: given, message: "Package name?" })
 * ```
 *
 * @category constructors
 * @since 1.0.0
 */
export const String = Effect.fn("Ask.String")(function* (options: StringOptions) {
  const after = yield* TextAfter.laidOut(options.textAfter);
  return yield* givenOrAsked(options.provided, options, after, () =>
    EffectPrompt.String(effectOptions(options, after)),
  );
});

/**
 * What `Ask.Select` and `Ask.MultiSelect` take beyond Effect's own select
 * options, whose `choices` are read when the question is asked.
 *
 * @category models
 * @since 1.0.0
 */
export interface Choosing<A, E, R, V = string>
  extends Answering<A>, Omit<EffectPrompt.SelectOptions<string>, "choices"> {
  /** The values to pick from, read only when no value was given. */
  readonly choices: Effect.Effect<
    ReadonlyArray<(NoInfer<V> & string) | EffectPrompt.SelectChoice<NoInfer<V>>>,
    E,
    R
  >;
  /** What the choices are, such as `templates`, for `EmptyChoices`. */
  readonly what: string;
}

/**
 * The options of `Ask.Select`, answered by an optional parameter
 * of the choices' values: text, or a flag of its own type, such as a boolean one.
 *
 * @category models
 * @since 1.0.0
 */
export interface SelectOptions<V = string, E = never, R = never> extends Choosing<
  Option.Option<V>,
  E,
  R,
  V
> {
  /** What `param` parsed from the command line, given or not. */
  readonly provided: Option.Option<NoInfer<V>>;
}

/**
 * The options of `Ask.MultiSelect`, answered by a repeatable flag or a
 * variadic argument, with Effect's `Prompt.MultiSelect` options.
 *
 * @category models
 * @since 1.0.0
 */
export interface MultiSelectOptions<E = never, R = never>
  extends Choosing<ReadonlyArray<string>, E, R>, EffectPrompt.MultiSelectOptions {}

/**
 * The choices `options` offers, each as a `SelectChoice`, and their titles,
 * listed when nobody can pick; failing with `EmptyChoices` when there are none.
 */
const offered = Effect.fnUntraced(function* <A, E, R, V>(options: Choosing<A, E, R, V>) {
  const choices = (yield* options.choices).map((choice): EffectPrompt.SelectChoice<V> =>
    typeof choice === "string" ? { title: choice, value: choice } : choice,
  );
  if (choices.length === 0) {
    return yield* new CliKitError.EmptyChoices({ what: options.what });
  }
  return { choices, available: choices.map((choice) => choice.title) };
});

/**
 * `given`'s value when there is one, and otherwise a pick from `options`'
 * choices at `prompt`. The parameter is checked before the choices are read,
 * so a miswired one is a defect even when there are none to pick.
 */
const givenOrPicked = Effect.fnUntraced(function* <B, A, E, R, V>(
  given: Option.Option<B>,
  options: Choosing<A, E, R, V>,
  after: TextAfter.LaidOut,
  prompt: (choices: ReadonlyArray<EffectPrompt.SelectChoice<V>>) => Effect.Effect<{
    readonly prompt: EffectPrompt.Prompt<B>;
    /** Puts in the styles of the choices, where they are laid out. */
    readonly restyle?: (frame: string) => string;
  }>,
) {
  if (Option.isSome(given)) {
    return given.value;
  }
  const ask = yield* Ask;
  yield* ask.check(options.param);
  const { choices, available } = yield* offered(options);
  const asked = yield* prompt(choices);
  const { restyle = (frame: string) => frame } = asked;
  // A boolean flag is given alone, never with one of the titles.
  const isFlag = choices.some(({ value }) => typeof value === "boolean");
  return yield* ask.ask({
    ...answeredBy(options, after),
    prompt: asked.prompt,
    restyle: (frame) => restyle(after.restyle(frame)),
    ...(isFlag ? {} : { available }),
  });
});

/**
 * Returns a choice's value when it was given, and otherwise one picked at
 * Effect's `Prompt.Select`.
 *
 * **When to use**
 *
 * Use for an optional flag or argument whose values are only known when the
 * command runs, such as the templates or packages in the repo.
 *
 * **Details**
 *
 * `choices` runs only when no value was given. A choice is its value, or a
 * `SelectChoice` shown by a title of its own, such as a name with its path
 * beside it, and any value its parameter parses to, such as `true` for a
 * boolean flag. Each choice's description is shown beside it, and may be
 * styled with `Style`. When it comes up empty, this fails with `EmptyChoices`, naming
 * `what` was looked for, whether or not anyone could pick. When nobody can
 * pick, it fails with `MissingInput`, listing the choices as they are shown.
 *
 * **Example** (Choosing a template)
 *
 * ```ts
 * import { Effect, Option } from "effect"
 * import { Flag } from "effect/cli"
 * import * as Ask from "@camocado/clikit/Ask"
 *
 * const templateFlag = Flag.String("template").pipe(Flag.optional, Ask.ifMissing)
 *
 * declare const given: Option.Option<string>
 *
 * const template = Ask.Select({
 *   param: templateFlag,
 *   provided: given,
 *   message: "Which template?",
 *   choices: Effect.succeed(["minimal", "full"]),
 *   what: "templates"
 * })
 * ```
 *
 * @category constructors
 * @since 1.0.0
 */
export const Select = Effect.fn("Ask.Select")(function* <V = string, E = never, R = never>(
  options: SelectOptions<V, E, R>,
) {
  const after = yield* TextAfter.laidOut(options.textAfter);
  return yield* givenOrPicked<V, Option.Option<V>, E, R, V>(
    options.provided,
    options,
    after,
    (choices) =>
      Effect.map(TextAfter.describedChoices(choices), (described) => ({
        prompt: EffectPrompt.Select({
          ...effectOptions(options, after),
          choices: described.choices,
        }),
        restyle: described.restyle,
      })),
  );
});

/**
 * The values given, when there are no fewer than `min` and no more than
 * `max`; otherwise Effect's `InvalidValue`, worded as Effect's parser words it,
 * inside the `UserError` Effect prints a handler's failure with.
 */
const withinBounds = Effect.fnUntraced(function* <E, R>(options: MultiSelectOptions<E, R>) {
  const count = options.provided.length;
  const { min, max } = options;
  const expected =
    min !== undefined && count < min
      ? valuesExpected("at least", min)
      : max !== undefined && count > max
        ? valuesExpected("at most", max)
        : undefined;
  if (expected === undefined) {
    return options.provided;
  }
  const { name, kind } = yield* CommandToRun.onlyName(options.param);
  // A handler's failure, so wrapped as Effect wraps one, to print under ERROR.
  return yield* new CliError.UserError({
    cause: new CliError.InvalidValue({
      option: name,
      value: `${count} ${kind === "flag" ? "occurrences" : "values"}`,
      expected,
      kind,
    }),
  });
});

/** `at least 2 values`, as Effect's parser words a bound. */
const valuesExpected = (bound: "at least" | "at most", limit: number) =>
  `${bound} ${limit} value${limit === 1 ? "" : "s"}`;

/**
 * Returns the values given when there are any, and otherwise several picked
 * at Effect's `Prompt.MultiSelect`.
 *
 * **When to use**
 *
 * Use for a repeatable flag or a variadic argument whose values are only
 * known when the command runs, such as the packages to act on.
 *
 * **Details**
 *
 * `choices` runs only when no value was given, and is shown as `Ask.Select`
 * shows it, failing the same way with `EmptyChoices` when it comes up empty.
 * The picks come back in the order `choices` lists them.
 *
 * `min` and `max` are Effect's: the prompt won't submit fewer or more, and
 * values given on the command line fail with Effect's `InvalidValue`, inside
 * a `UserError`, when there are fewer or more, as `Flag.between` would. With a `min` of 1 or
 * more, nobody to pick fails with `MissingInput`, listing the choices;
 * without one, it gives an empty list.
 *
 * **Example** (Choosing at least one package)
 *
 * ```ts
 * import { Effect } from "effect"
 * import { Flag } from "effect/cli"
 * import * as Ask from "@camocado/clikit/Ask"
 *
 * const packageFlag = Flag.String("package").pipe(Flag.atLeast(0), Ask.ifMissing)
 *
 * declare const given: ReadonlyArray<string>
 *
 * const packages = Ask.MultiSelect({
 *   param: packageFlag,
 *   provided: given,
 *   message: "Which packages?",
 *   choices: Effect.succeed(["clikit", "repokit"]),
 *   what: "packages",
 *   min: 1
 * })
 * ```
 *
 * @category constructors
 * @since 1.0.0
 */
export const MultiSelect = Effect.fn("Ask.MultiSelect")(function* <E = never, R = never>(
  options: MultiSelectOptions<E, R>,
) {
  const after = yield* TextAfter.laidOut(options.textAfter);
  if (options.provided.length > 0) {
    return yield* withinBounds(options);
  }
  const picked = givenOrPicked<ReadonlyArray<string>, ReadonlyArray<string>, E, R, string>(
    Option.none(),
    options,
    after,
    (choices) =>
      Effect.succeed({
        prompt: EffectPrompt.MultiSelect({ ...effectOptions(options, after), choices }),
      }),
  );
  return yield* (options.min ?? 0) > 0
    ? picked
    : Effect.catchTag(picked, "MissingInput", () => Effect.succeed([]));
});

/** A confirmation's flag as given: `true` when given, otherwise nothing, to ask. */
const confirmed = (provided: boolean): Option.Option<boolean> =>
  provided ? Option.some(true) : Option.none();

/**
 * The options of `Ask.Confirm`: Effect's `Prompt.Confirm` options, answered
 * by a boolean flag such as `--auto-confirm`.
 *
 * @category models
 * @since 1.0.0
 */
export interface ConfirmOptions
  extends Answering<boolean>, Omit<EffectPrompt.ConfirmOptions, "initial" | "placeholder"> {}

/**
 * Returns `true` when the flag was given, and otherwise asks at Effect's
 * `Prompt.Confirm`, where one key answers: `y` (or `t`) confirms, and `n`, `f`
 * or Enter alone answers no. It takes no `initial` or `placeholder`, so the
 * default is always no and the prompt always shows `(y/N)`.
 *
 * **When to use**
 *
 * The convenient confirmation, for a change that is easy to undo. For one
 * that isn't, `Ask.ConfirmToggle` takes two deliberate keys and
 * `Ask.ConfirmTyped` a typed `yes`. Use `Confirmation.confirm` to skip
 * the question during a dry run or under `--auto-confirm`.
 *
 * **Details**
 *
 * When nobody can answer, it fails with `MissingInput` naming the flag.
 *
 * **Example** (Confirming a removal)
 *
 * ```ts
 * import { Flag } from "effect/cli"
 * import * as Ask from "@camocado/clikit/Ask"
 *
 * const autoConfirm = Flag.Boolean("auto-confirm").pipe(Flag.withDefault(false), Ask.ifMissing)
 *
 * declare const given: boolean
 *
 * const confirmed = Ask.Confirm({ param: autoConfirm, provided: given, message: "Remove it?" })
 * ```
 *
 * @category constructors
 * @since 1.0.0
 */
export const Confirm = Effect.fn("Ask.Confirm")(function* (options: ConfirmOptions) {
  const after = yield* TextAfter.laidOut(options.textAfter);
  return yield* givenOrAsked(confirmed(options.provided), options, after, () =>
    EffectPrompt.Confirm({ ...effectOptions(options, after), initial: false, placeholder: {} }),
  );
});

/**
 * The options of `Ask.ConfirmToggle`: Effect's `Prompt.Toggle` options,
 * answered by a boolean flag such as `--auto-confirm`.
 *
 * @category models
 * @since 1.0.0
 */
export interface ConfirmToggleOptions
  extends Answering<boolean>, Omit<EffectPrompt.ToggleOptions, "initial" | "active" | "inactive"> {
  /** The side that answers yes, `yes` unless given. */
  readonly active?: string | SwitchSide;
  /** The side that answers no, `no` unless given. */
  readonly inactive?: string | SwitchSide;
}

/**
 * Returns `true` when the flag was given, and otherwise asks at Effect's
 * `Prompt.Toggle`, labelled `yes` and `no` unless `active` and `inactive` say
 * otherwise: a switch that starts at no, moved with the arrow keys or tab,
 * and submitted with Enter. It takes no `initial`, so Enter alone answers no,
 * and confirming takes two deliberate keys.
 *
 * **When to use**
 *
 * Use to confirm a change that is hard to undo, where a single stray key
 * mustn't confirm it. For the strictest, use `Ask.ConfirmTyped`.
 *
 * **Details**
 *
 * When nobody can answer, it fails with `MissingInput` naming the flag.
 *
 * **Example** (Confirming a deletion)
 *
 * ```ts
 * import { Flag } from "effect/cli"
 * import * as Ask from "@camocado/clikit/Ask"
 *
 * const autoConfirm = Flag.Boolean("auto-confirm").pipe(Flag.withDefault(false), Ask.ifMissing)
 *
 * declare const given: boolean
 *
 * const deleting = Ask.ConfirmToggle({ param: autoConfirm, provided: given, message: "Delete it?" })
 * ```
 *
 * @category constructors
 * @since 1.0.0
 */
export const ConfirmToggle = Effect.fn("Ask.ConfirmToggle")(function* (
  options: ConfirmToggleOptions,
) {
  const active = sideOf(options.active, "yes");
  const inactive = sideOf(options.inactive, "no");
  const after = yield* TextAfter.laidOut(options.textAfter, [active, inactive]);
  return yield* givenOrAsked(confirmed(options.provided), options, after, () =>
    EffectPrompt.Toggle({
      ...effectOptions(options, after),
      active: active.label,
      inactive: inactive.label,
      initial: false,
    }),
  );
});

/**
 * The options of `Ask.ConfirmTyped`: Effect's `Prompt.String` options but
 * `default` and `validate`, answered by a boolean flag such as
 * `--auto-confirm`.
 *
 * @category models
 * @since 1.0.0
 */
export interface ConfirmTypedOptions
  extends Answering<boolean>, Omit<EffectPrompt.TextOptions, "default" | "validate"> {}

/** A typed answer, `yes` or `no`, or the sentence asking for one. */
const yesOrNo = (value: string) =>
  value === "yes" || value === "no" ? Effect.succeed(value) : Effect.fail("Type yes or no");

/**
 * Returns `true` when the flag was given, and otherwise asks at Effect's
 * `Prompt.String` for `yes` or `no`, typed in full and submitted with Enter.
 * Anything else, Enter alone included, shows `Type yes or no` and asks again.
 *
 * **When to use**
 *
 * The strictest confirmation, for a change that can't be undone, such as
 * deleting data.
 *
 * **Details**
 *
 * `message` is the question alone: it adds `Type yes to confirm:` after it,
 * with `yes` styled as `code` by the run's `Style`, so the word to type stands
 * out. When nobody can answer, it fails with `MissingInput` naming the flag.
 *
 * **Example** (Confirming a deletion that can't be undone)
 *
 * ```ts
 * import { Flag } from "effect/cli"
 * import * as Ask from "@camocado/clikit/Ask"
 *
 * const autoConfirm = Flag.Boolean("auto-confirm").pipe(Flag.withDefault(false), Ask.ifMissing)
 *
 * declare const given: boolean
 *
 * const deleting = Ask.ConfirmTyped({
 *   param: autoConfirm,
 *   provided: given,
 *   message: "Delete the widget and its data?"
 * })
 * ```
 *
 * @category constructors
 * @since 1.0.0
 */
export const ConfirmTyped = Effect.fn("Ask.ConfirmTyped")(function* (options: ConfirmTypedOptions) {
  const after = yield* TextAfter.laidOut(options.textAfter);
  // Optional, so it fits where any confirmation does; `CliKit.layer` always provides it.
  const style = yield* Effect.serviceOption(Style.Style);
  const yes = Option.match(style, { onNone: () => "yes", onSome: ({ code }) => code("yes") });
  return yield* givenOrAsked(confirmed(options.provided), options, after, () =>
    EffectPrompt.String({
      ...effectOptions(options, after),
      message: `${options.message}${after.message === undefined ? " " : `\n${after.message}\n${TextAfter.INDENT}`}Type ${yes} to confirm:`,
      default: "",
      validate: yesOrNo,
    }).pipe(EffectPrompt.map((answer) => answer === "yes")),
  );
});

/**
 * The options of `Ask.Toggle`: Effect's `Prompt.Toggle` options, answered by
 * an optional boolean flag.
 *
 * @category models
 * @since 1.0.0
 */
export interface ToggleOptions
  extends
    Answering<Option.Option<boolean>>,
    Omit<EffectPrompt.ToggleOptions, "active" | "inactive"> {
  /** The side that answers yes, `on` unless given. */
  readonly active?: string | SwitchSide;
  /** The side that answers no, `off` unless given. */
  readonly inactive?: string | SwitchSide;
}

/**
 * Returns a boolean flag's value when it was given, and otherwise asks at
 * Effect's `Prompt.Toggle`: an on-or-off switch, starting at `initial`, moved
 * with the arrow keys or tab, and submitted with Enter.
 *
 * **When to use**
 *
 * Use for a setting that is on or off, such as whether to watch for changes.
 * To confirm before acting, use `Ask.Confirm`, `Ask.ConfirmToggle` or
 * `Ask.ConfirmTyped`.
 *
 * **Details**
 *
 * Its flag is optional (`Flag.optional`), so a value given either way, such
 * as `--watch` or `--no-watch`, is told apart from none given, which asks.
 * When nobody can answer, it fails with `MissingInput` naming the flag.
 *
 * **Example** (Asking whether to watch)
 *
 * ```ts
 * import { Option } from "effect"
 * import { Flag } from "effect/cli"
 * import * as Ask from "@camocado/clikit/Ask"
 *
 * const watch = Flag.Boolean("watch").pipe(Flag.optional, Ask.ifMissing)
 *
 * declare const given: Option.Option<boolean>
 *
 * const watching = Ask.Toggle({
 *   param: watch,
 *   provided: given,
 *   message: "Watch for changes?",
 *   active: { label: "yes", description: "builds again on each change" },
 *   inactive: { label: "no", description: "builds once" }
 * })
 * ```
 *
 * @category constructors
 * @since 1.0.0
 */
export const Toggle = Effect.fn("Ask.Toggle")(function* (options: ToggleOptions) {
  // Effect's own labels, for a side that gives none.
  const active = sideOf(options.active, "on");
  const inactive = sideOf(options.inactive, "off");
  const after = yield* TextAfter.laidOut(options.textAfter, [active, inactive]);
  return yield* givenOrAsked(options.provided, options, after, () =>
    EffectPrompt.Toggle({
      ...effectOptions(options, after),
      active: active.label,
      inactive: inactive.label,
    }),
  );
});
