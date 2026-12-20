import { NodeServices } from "@effect/platform-node";
import { describe, expect, layer } from "@effect/vitest";
import {
  Effect,
  Exit,
  FileSystem,
  Layer,
  Option,
  Path,
  Result,
  Runtime,
  Schema,
  type Terminal,
} from "effect";
import { Argument, CliError, Command, Flag, GlobalFlag, Prompt as EffectPrompt } from "effect/cli";
import { TestTerminal } from "effect/testing";
import * as Ask from "@camocado/clikit/Ask";
import * as CliKit from "@camocado/clikit/CliKit";
import * as CliKitError from "@camocado/clikit/CliKitError";
import * as Confirmation from "@camocado/clikit/Confirmation";
import * as DryRun from "@camocado/clikit/DryRun";
import * as Output from "@camocado/clikit/Output";
import * as Style from "@camocado/clikit/Style";
import type * as TestCli from "@camocado/clikit/testing/TestCli";
import * as Toy from "./utils/toy.ts";

/**
 * Seam A: CliKit's contract, through Effect's own `Command.run` with
 * `CliKit.withRunMode` and `CliKit.layer`, over a toy command tree that
 * exists only here. Each leaf returns a result or fails one way.
 */

/** An error meant for people: Effect prints its `userMessage`. */
class Refused extends Schema.TaggedError<Refused>()("Refused", {
  what: Schema.String,
}) {
  override get message() {
    return `the toy won't ${this.what}`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

/** An error naming paths, one inside the toy's root and one outside it. */
class Lost extends Schema.TaggedError<Lost>()("Lost", {
  paths: Schema.Array(Schema.String),
}) {
  override get message() {
    return `lost: ${this.paths.join(", ")}`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

/** A plain error: no `userMessage`, no exit code of its own. */
class Plain extends Schema.TaggedError<Plain>()("Plain", {
  message: Schema.String,
}) {}

/** An error declaring its own code. */
class Teapot extends Schema.TaggedError<Teapot>()("Teapot", {
  message: Schema.String,
}) {
  override get [Runtime.errorExitCode]() {
    return 42;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

const failing = <E>(name: string, error: E) => Command.make(name, {}, () => Effect.fail(error));

const greet = Command.make("greet", {}, () =>
  Effect.succeed({ greeting: "hello" }).pipe(
    Output.command({
      result: Schema.Struct({ greeting: Schema.String }),
      text: (result) => Effect.succeed([result.greeting]),
    }),
  ),
);

/** A Result whose text is styled by meaning. */
const shout = Command.make("shout", {}, () =>
  Effect.succeed({ word: "hey" }).pipe(
    Output.command({
      result: Schema.Struct({ word: Schema.String }),
      text: (result) =>
        Effect.map(Style.Style, (style) => [
          `${style.bold(style.addition(result.word))} ${style.code("x")}`,
        ]),
    }),
  ),
);

/** A Result with advice, and the same command failing: advice follows only a Result. */
const advised = (handler: Effect.Effect<{ readonly word: string }, Refused>) =>
  handler.pipe(
    Output.command({
      result: Schema.Struct({ word: Schema.String }),
      text: (result) => Effect.succeed([`said ${result.word}`]),
      advice: (result) => Effect.succeed([`now say ${result.word} again`]),
    }),
  );
const advise = Command.make("advise", {}, () => advised(Effect.succeed({ word: "hey" })));
const adviseFailing = Command.make("advise-failing", {}, () =>
  Effect.fail(Refused.make({ what: "speak" })).pipe(advised),
);

const deep = Command.make("deep").pipe(
  Command.withSubcommands([failing("down", Plain.make({ message: "deep down" }))]),
);

const deployTarget = Argument.String("target").pipe(Argument.optional, Ask.ifMissing);
const deployTag = Flag.String("tag").pipe(
  Flag.withMetavar("image-tag"),
  Flag.withAlias("t"),
  Flag.optional,
  Ask.ifMissing,
);
const deployRegion = Flag.String("region").pipe(Flag.optional, Ask.conditionally);

/**
 * Two parameters asked if missing, a positional `<target>` and `--tag` with a
 * metavar, and `--region`, asked conditionally: only for production.
 */
const deploy = Command.make(
  "deploy",
  {
    target: deployTarget,
    tag: deployTag,
    region: deployRegion,
    verbose: Flag.Boolean("verbose").pipe(Flag.withDefault(false)),
  },
  (options) =>
    Effect.gen(function* () {
      const target = yield* Ask.String({
        param: deployTarget,
        provided: options.target,
        message: "Target?",
      });
      const tag = yield* Ask.String({
        param: deployTag,
        provided: options.tag,
        message: "Image tag?",
      });
      const region =
        target === "production"
          ? yield* Ask.String({ param: deployRegion, provided: options.region, message: "Region?" })
          : "local";
      return { target, tag, region };
    }).pipe(
      Output.command({
        result: Schema.Struct({ target: Schema.String, tag: Schema.String, region: Schema.String }),
        text: (result) => Effect.succeed([result.target]),
      }),
    ),
);

const wipeAutoConfirm = Flag.Boolean("auto-confirm").pipe(Flag.withDefault(false), Ask.ifMissing);

/** Any Effect prompt, asked through `Ask.Prompt`: a confirmation `--auto-confirm` answers. */
const wipe = Command.make("wipe", { autoConfirm: wipeAutoConfirm }, (options) =>
  Effect.gen(function* () {
    const wiped =
      options.autoConfirm ||
      (yield* Ask.Prompt({
        prompt: EffectPrompt.Confirm({ message: "Wipe?", initial: false }),
        param: wipeAutoConfirm,
      }));
    return { wiped };
  }).pipe(
    Output.command({
      result: Schema.Struct({ wiped: Schema.Boolean }),
      text: (result) => Effect.succeed([String(result.wiped)]),
    }),
  ),
);

const pickSize = Flag.String("size").pipe(Flag.optional, Ask.ifMissing);

/** A choice built at run time: `--size` from `sizes`, which `--none` empties. */
const pick = Command.make(
  "pick",
  {
    size: pickSize,
    none: Flag.Boolean("none").pipe(Flag.withDefault(false)),
    titled: Flag.Boolean("titled").pipe(Flag.withDefault(false)),
  },
  (options) =>
    Ask.Select({
      param: pickSize,
      provided: options.size,
      message: "Size?",
      choices: Effect.succeed(
        options.none
          ? []
          : options.titled
            ? [
                { title: "small (fits one)", value: "small" },
                { title: "large (fits two)", value: "large" },
              ]
            : ["small", "large"],
      ),
      what: "sizes",
    }).pipe(
      Effect.map((size) => ({ size })),
      Output.command({
        result: Schema.Struct({ size: Schema.String }),
        text: (result) => Effect.succeed([result.size]),
      }),
    ),
);

const surveyName = Flag.String("name").pipe(Flag.optional, Ask.ifMissing);
const surveyColour = Flag.String("colour").pipe(Flag.optional, Ask.ifMissing);

/**
 * Two questions, the second with an explainer, then the Result, or a failure
 * under `--fail`.
 */
const survey = Command.make(
  "survey",
  {
    name: surveyName,
    colour: surveyColour,
    fail: Flag.Boolean("fail").pipe(Flag.withDefault(false)),
  },
  (options) =>
    Effect.gen(function* () {
      const name = yield* Ask.String({
        param: surveyName,
        provided: options.name,
        message: "Name?",
      });
      const colour = yield* Ask.String({
        param: surveyColour,
        provided: options.colour,
        message: "Colour?",
        textBefore: "The colour goes on the badge.",
      });
      if (options.fail) {
        return yield* Refused.make({ what: "paint" });
      }
      return { name, colour };
    }).pipe(
      Output.command({
        result: Schema.Struct({ name: Schema.String, colour: Schema.String }),
        text: (result) => Effect.succeed([`${result.name} ${result.colour}`]),
      }),
    ),
);

const manySizes = Flag.String("size").pipe(Flag.atLeast(0), Ask.ifMissing);

/**
 * Several values picked from a list built at run time: `--size`, repeated,
 * from `sizes`, which `--none` empties: at least one, unless `--optional`.
 */
const many = Command.make(
  "many",
  {
    sizes: manySizes,
    none: Flag.Boolean("none").pipe(Flag.withDefault(false)),
    optional: Flag.Boolean("optional").pipe(Flag.withDefault(false)),
  },
  (options) =>
    Ask.MultiSelect({
      param: manySizes,
      provided: options.sizes,
      message: "Sizes?",
      choices: Effect.succeed(options.none ? [] : ["small", "medium", "large"]),
      what: "sizes",
      min: options.optional ? 0 : 1,
    }).pipe(
      Effect.map((sizes) => ({ sizes })),
      Output.command({
        result: Schema.Struct({ sizes: Schema.Array(Schema.String) }),
        text: (result) => Effect.succeed([result.sizes.join(",")]),
      }),
    ),
);

const EraseResult = Schema.Struct({ confirmed: Schema.Boolean, dryRun: Schema.Boolean });

/** A removal with confirmation and a dry run. */
const erase = Command.make(
  "erase",
  { autoConfirm: Confirmation.flag, dryRun: DryRun.flag },
  ({ autoConfirm }) =>
    Effect.gen(function* () {
      const confirmed = yield* Confirmation.confirm({
        question: Ask.Confirm,
        provided: autoConfirm,
        message: "Erase?",
      });
      const dryRun = yield* DryRun.DryRun;
      return { confirmed, dryRun };
    }).pipe(
      Output.command({
        result: EraseResult,
        text: (result) => Effect.succeed([String(result.confirmed)]),
      }),
    ),
).pipe(DryRun.provide);

/** A confirmation through `Ask.ConfirmToggle`, which `--auto-confirm` skips, in a command with no dry run. */
const flip = Command.make("flip", { autoConfirm: Confirmation.flag }, (options) =>
  Confirmation.confirm({
    question: Ask.ConfirmToggle,
    provided: options.autoConfirm,
    message: "Flip?",
  }).pipe(
    Effect.provideService(DryRun.DryRun, false),
    Effect.map((flipped) => ({ flipped })),
    Output.command({
      result: Schema.Struct({ flipped: Schema.Boolean }),
      text: (result) => Effect.succeed([String(result.flipped)]),
    }),
  ),
);

/** A text prompt's options with a preset answer, which `Ask.ConfirmTyped` must ignore. */
const typedOptions = { message: "Drop it?", default: "yes" };

/**
 * A confirmation through `Ask.ConfirmTyped`, which `--auto-confirm` skips, in a
 * command with no dry run. It is given a default, so Enter alone tests that
 * the default is ignored.
 */
const typed = Command.make("typed", { autoConfirm: Confirmation.flag }, (options) =>
  Confirmation.confirm({
    ...typedOptions,
    question: Ask.ConfirmTyped,
    provided: options.autoConfirm,
  }).pipe(
    Effect.provideService(DryRun.DryRun, false),
    Effect.map((dropped) => ({ dropped })),
    Output.command({
      result: Schema.Struct({ dropped: Schema.Boolean }),
      text: (result) => Effect.succeed([String(result.dropped)]),
    }),
  ),
);

const watchFlag = Flag.Boolean("watch").pipe(Flag.optional, Ask.ifMissing);

/** A setting through `Ask.Toggle`, given as `--watch` or `--no-watch`; `--on` starts it on. */
const watch = Command.make(
  "watch",
  { watch: watchFlag, on: Flag.Boolean("on").pipe(Flag.withDefault(false)) },
  (options) =>
    Ask.Toggle({
      param: watchFlag,
      provided: options.watch,
      message: "Watch?",
      initial: options.on,
    }).pipe(
      Effect.map((watching) => ({ watching })),
      Output.command({
        result: Schema.Struct({ watching: Schema.Boolean }),
        text: (result) => Effect.succeed([String(result.watching)]),
      }),
    ),
);

const pairSizes = Flag.String("size").pipe(Flag.atLeast(0), Ask.ifMissing);

/** Exactly two sizes, given as `--size` twice or picked. */
const pair = Command.make("pair", { sizes: pairSizes }, (options) =>
  Ask.MultiSelect({
    param: pairSizes,
    provided: options.sizes,
    message: "Two sizes?",
    choices: Effect.succeed(["small", "medium", "large"]),
    what: "sizes",
    min: 2,
    max: 2,
  }).pipe(
    Effect.map((sizes) => ({ sizes })),
    Output.command({
      result: Schema.Struct({ sizes: Schema.Array(Schema.String) }),
      text: (result) => Effect.succeed([result.sizes.join(",")]),
    }),
  ),
);

const labelFiles = Argument.String("file").pipe(Argument.variadic(), Ask.ifMissing);
const labelTags = Flag.String("tag").pipe(Flag.atLeast(0), Ask.ifMissing);

/**
 * Several values from a variadic argument and a repeatable flag in one
 * command: `<file...>`, then `--tag`, each picked when none was given.
 */
const label = Command.make("label", { files: labelFiles, tags: labelTags }, (options) =>
  Effect.gen(function* () {
    const files = yield* Ask.MultiSelect({
      param: labelFiles,
      provided: options.files,
      message: "Files?",
      choices: Effect.succeed(["a.ts", "b.ts"]),
      what: "files",
      min: 1,
    });
    const tags = yield* Ask.MultiSelect({
      param: labelTags,
      provided: options.tags,
      message: "Tags?",
      choices: Effect.succeed(["new", "old"]),
      what: "tags",
      min: 1,
    });
    return { files, tags };
  }).pipe(
    Output.command({
      result: Schema.Struct({
        files: Schema.Array(Schema.String),
        tags: Schema.Array(Schema.String),
      }),
      text: (result) => Effect.succeed([`${result.files.join(",")} ${result.tags.join(",")}`]),
    }),
  ),
);

const stray = Flag.String("stray").pipe(Flag.optional, Ask.conditionally);
const thisOrThat = Flag.String("this").pipe(
  Flag.orElse(() => Flag.String("that")),
  Flag.optional,
  Ask.conditionally,
);

/**
 * A question naming a parameter its command lacks, `--stray`, or under
 * `--ambiguous` one built from two, `--this` or `--that`.
 */
const miswired = Command.make(
  "miswired",
  { either: thisOrThat, ambiguous: Flag.Boolean("ambiguous").pipe(Flag.withDefault(false)) },
  (options) =>
    Ask.String({
      param: options.ambiguous ? thisOrThat : stray,
      provided: options.either,
      message: "Which?",
    }),
);

/** A choice naming `--stray`, which its command lacks, from no choices at all. */
const miswiredPick = Command.make("miswired-pick", {}, () =>
  Ask.Select({
    param: stray,
    provided: Option.none<string>(),
    message: "Which?",
    choices: Effect.succeed([]),
    what: "strays",
  }),
);

/**
 * A global flag that takes a value, which Effect reads anywhere on the line,
 * so its value can come before a subcommand spelled the same.
 */
const Profile = GlobalFlag.Setting("profile")({
  flag: Flag.String("profile").pipe(Flag.withDefault("dev")),
});

const toy = Command.make("toy").pipe(
  Command.withSubcommands([
    greet,
    shout,
    advise,
    adviseFailing,
    deploy,
    pick,
    many,
    label,
    survey,
    wipe,
    erase,
    flip,
    typed,
    watch,
    pair,
    miswired,
    miswiredPick,
    failing("refuse", Refused.make({ what: "go" })),
    Command.make(
      "lose",
      { paths: Argument.String("path").pipe(Argument.variadic()) },
      ({ paths }) => Effect.fail(Lost.make({ paths })),
    ),
    Command.make("root", {}, () =>
      Effect.gen(function* () {
        return { root: yield* CliKit.Root };
      }).pipe(
        Output.command({
          result: Schema.Struct({ root: Schema.String }),
          text: (result) => Effect.succeed([result.root]),
        }),
      ),
    ),
    failing("plain", Plain.make({ message: "plainly not" })),
    failing("teapot", Teapot.make({ message: "short and stout" })),
    Command.make("crash", {}, () => Effect.die(new Error("boom"))),
    Command.make("halt", {}, () => Effect.interrupt),
    deep,
  ]),
  Command.withGlobalFlags([Profile]),
);

/** What a run sees of the machine. */
type Machine = Omit<TestCli.Options, "args">;

/** Run the toy on `args`. */
const run = (args: ReadonlyArray<string>, machine: Machine = {}) =>
  Toy.run({ command: toy, args, machine });

/** Run the toy on `args`; the defect it died with, if it did. */
const defectOf = (args: ReadonlyArray<string>, machine: Machine) =>
  run(args, machine).pipe(Effect.map(({ exit }) => Exit.findDefect(exit).pipe(Result.getSuccess)));

/** Presses each key, by its name, such as `down`. */
const press = (...names: ReadonlyArray<string>) =>
  Effect.forEach(names, (name) => TestTerminal.inputKey(name));

/**
 * Run the toy on `args` at a terminal where a person presses `keys`: how it
 * went, and the screen as they see it, with stdout and stderr in the order
 * written and each prompt as one `prompt` line.
 */
const onScreen = (
  args: ReadonlyArray<string>,
  keys: Effect.Effect<unknown, never, Terminal.Terminal>,
  {
    colors = false,
    spacing = {},
  }: Pick<Machine, "colors"> & Pick<Parameters<typeof Toy.run>[0], "spacing"> = {},
) =>
  Effect.map(
    Toy.run({ command: toy, args, spacing, machine: { colors, terminal: keys } }),
    (outcome) => {
      const lines = outcome.written.map(({ to, text }) =>
        to === "terminal" ? "prompt" : `${to} ${text}`,
      );
      const screen = lines.filter((line, at) => line !== "prompt" || lines[at - 1] !== "prompt");
      return { ...outcome, screen };
    },
  );

/**
 * Type-level: a command that asks requires the command tree, and
 * `CliKit.withRunMode` on its root provides it, so a CLI that leaves it out
 * doesn't compile. Checked on the commands' types alone, so no Effect value
 * is built with a service missing. If either fact stops holding, its line
 * fails `vpr check`. Never run.
 */
const asks = Command.make("asks", {}, () =>
  Ask.String({
    param: Argument.String("name").pipe(Argument.optional, Ask.ifMissing),
    provided: Option.none(),
    message: "Name?",
  }),
);
/** The services a command's handler needs. */
type Needs<C> =
  C extends Command.Command<infer _Name, infer _Input, infer _Context, infer _E, infer R>
    ? R
    : never;
/** Whether a command needs `S`. */
type NeedsService<C, S> = [S] extends [Needs<C>] ? true : false;
export const runModeTypes: [
  asking: NeedsService<typeof asks, Ask.CommandTree>,
  withRunMode: NeedsService<
    ReturnType<
      typeof CliKit.withRunMode<"asks", {}, {}, CliKitError.MissingInput, Needs<typeof asks>>
    >,
    Ask.CommandTree
  >,
] = [true, false];

/**
 * Type-level: each question takes only a parameter marked with when it is
 * asked (`Ask.ifMissing` or `Ask.conditionally`), whose value is what it
 * answers with: `Ask.String` an `Option<string>`, `Ask.Select` an
 * `Option` of its choices' values,
 * `Ask.MultiSelect` a `ReadonlyArray<string>`, `Ask.Toggle` an
 * `Option<boolean>`, the confirmations a `boolean`, and `Ask.Prompt` any. A
 * parameter of the wrong type doesn't compile. If any of these stops holding,
 * its line fails `vpr check`. Never run.
 */
type Takes<Slot, P> = [P] extends [Slot] ? true : false;
/** `P`, marked with when it is asked. */
type Marked<P> = P & Ask.Asked;
type StringParam = Ask.StringOptions["param"];
type SelectParam = Ask.SelectOptions["param"];
type MultiSelectParam = Ask.MultiSelectOptions["param"];
type ToggleParam = Ask.ToggleOptions["param"];
type ConfirmParam = Ask.ConfirmOptions["param"];
type ConfirmToggleParam = Ask.ConfirmToggleOptions["param"];
type ConfirmTypedParam = Ask.ConfirmTypedOptions["param"];
type PromptParam = Ask.PromptOptions<unknown>["param"];
/** Each question takes the parameter it answers with. */
export const takes: [
  stringOptionalText: Takes<StringParam, typeof deployTarget>,
  selectOptionalText: Takes<SelectParam, typeof pickSize>,
  multiSelectVariadic: Takes<MultiSelectParam, typeof labelFiles>,
  multiSelectRepeated: Takes<MultiSelectParam, typeof manySizes>,
  toggleOptionalBoolean: Takes<ToggleParam, typeof watchFlag>,
  confirmBoolean: Takes<ConfirmParam, typeof Confirmation.flag>,
  confirmToggleBoolean: Takes<ConfirmToggleParam, typeof Confirmation.flag>,
  confirmTypedBoolean: Takes<ConfirmTypedParam, typeof Confirmation.flag>,
  promptBoolean: Takes<PromptParam, typeof Confirmation.flag>,
  promptNumber: Takes<PromptParam, Marked<Flag.Flag<number>>>,
  stringConditionally: Takes<StringParam, typeof deployRegion>,
] = [true, true, true, true, true, true, true, true, true, true, true];
/** And no other: none of another type, marked or not. */
export const refuses: [
  stringRequiredText: Takes<StringParam, Marked<Flag.Flag<string>>>,
  stringOptionalNumber: Takes<StringParam, Marked<Flag.Flag<Option.Option<number>>>>,
  selectRepeated: Takes<SelectParam, typeof manySizes>,
  multiSelectOptionalText: Takes<MultiSelectParam, typeof pickSize>,
  multiSelectNumbers: Takes<MultiSelectParam, Marked<Flag.Flag<ReadonlyArray<number>>>>,
  toggleBoolean: Takes<ToggleParam, typeof Confirmation.flag>,
  confirmOptionalText: Takes<ConfirmParam, typeof pickSize>,
  confirmToggleOptionalBoolean: Takes<ConfirmToggleParam, typeof watchFlag>,
  confirmTypedOptionalText: Takes<ConfirmTypedParam, typeof pickSize>,
] = [false, false, false, false, false, false, false, false, false];
/** And none unmarked, even of the right type. */
export const refusesUnmarked: [
  string: Takes<StringParam, Flag.Flag<Option.Option<string>>>,
  select: Takes<SelectParam, Argument.Argument<Option.Option<string>>>,
  multiSelect: Takes<MultiSelectParam, Flag.Flag<ReadonlyArray<string>>>,
  toggle: Takes<ToggleParam, Flag.Flag<Option.Option<boolean>>>,
  confirm: Takes<ConfirmParam, Flag.Flag<boolean>>,
  confirmToggle: Takes<ConfirmToggleParam, Flag.Flag<boolean>>,
  confirmTyped: Takes<ConfirmTypedParam, Flag.Flag<boolean>>,
  prompt: Takes<PromptParam, Flag.Flag<number>>,
] = [false, false, false, false, false, false, false, false];

layer(NodeServices.layer)((it) => {
  describe("a result", () => {
    it.effect("prints as text on stdout, exiting 0", () =>
      Effect.gen(function* () {
        const outcome = yield* run(["greet"]);
        expect(outcome.code).toBe(0);
        expect(outcome.stdout).toBe("hello");
      }),
    );

    it.effect("under --json is the result alone", () =>
      Effect.gen(function* () {
        const outcome = yield* run(["greet", "--json"]);
        expect(outcome.code).toBe(0);
        // Exactly the Result: nothing around it, not even a blank line.
        expect(outcome.stdout).toBe('{\n  "greeting": "hello"\n}');
      }),
    );
  });

  describe("advice", () => {
    it.effect("prints on stderr after the Result's text", () =>
      Effect.gen(function* () {
        const { code, written } = yield* run(["advise"]);
        expect(code).toBe(0);
        expect(written).toEqual([
          { to: "stdout", text: "said hey" },
          { to: "stderr", text: "now say hey again" },
        ]);
      }),
    );

    it.effect("under --json follows the Result on stderr, leaving stdout the Result alone", () =>
      Effect.gen(function* () {
        const { code, stdout, stderr, written } = yield* run(["advise", "--json"]);
        expect(code).toBe(0);
        expect(written.map(({ to }) => to)).toEqual(["stdout", "stderr"]);
        expect(JSON.parse(stdout)).toEqual({ word: "hey" });
        expect(stderr).toBe("now say hey again");
      }),
    );

    it.effect("never follows a failure", () =>
      Effect.gen(function* () {
        const outcome = yield* run(["advise-failing"]);
        expect(outcome.code).toBe(1);
        expect(outcome.stdout).toBe("");
        // The failure alone: Effect's error, and no advice after it.
        expect(outcome.stderr.trim()).toBe("ERROR\n  the toy won't speak");
      }),
    );
  });

  describe("a Result's text, styled", () => {
    it.effect("is plain when the terminal can't colour", () =>
      Effect.gen(function* () {
        const outcome = yield* run(["shout"]);
        expect(outcome.code).toBe(0);
        expect(outcome.stdout).toBe("hey x");
      }),
    );

    it.effect("is coloured by meaning when it can", () =>
      Effect.gen(function* () {
        const outcome = yield* run(["shout"], { colors: true });
        expect(outcome.code).toBe(0);
        expect(outcome.stdout).toBe("\x1b[1m\x1b[32mhey\x1b[39m\x1b[22m \x1b[36mx\x1b[39m");
      }),
    );

    it.effect("under --json is the Result, with no escape code", () =>
      Effect.gen(function* () {
        const outcome = yield* run(["shout", "--json"], { colors: true });
        expect(outcome.code).toBe(0);
        expect(JSON.parse(outcome.stdout)).toEqual({ word: "hey" });
      }),
    );
  });

  describe("a suggested parameter", () => {
    it.effect("given, is not asked for", () =>
      Effect.gen(function* () {
        const outcome = yield* run(["deploy", "staging", "--tag", "v1", "--json"]);
        expect(outcome.code).toBe(0);
        expect(JSON.parse(outcome.stdout)).toEqual({
          target: "staging",
          tag: "v1",
          region: "local",
        });
      }),
    );

    it.effect("missing, is asked for when someone can answer, and quitting there exits 130", () =>
      Effect.gen(function* () {
        // Asking meets an ended input: the person quit at the prompt.
        const outcome = yield* run(["deploy"], { terminal: Effect.void });
        expect(outcome.code).toBe(130);
        expect(outcome.stdout).toBe("");
      }),
    );

    it.effect("missing with nobody to answer, fails naming every one missing in one command", () =>
      Effect.gen(function* () {
        const outcome = yield* run(["deploy"]);
        expect(outcome.code).toBe(1);
        expect(outcome.stdout).toBe("");
        expect(outcome.stderr).toContain(
          "ERROR\n  no prompt can be answered here, so pass <target>\n  toy deploy <target> --tag <image-tag>",
        );
      }),
    );

    it.effect("keeps a global flag's value spelled like the subcommand after it", () =>
      Effect.gen(function* () {
        const outcome = yield* run(["--profile", "deploy", "deploy", "--tag", "v1"]);
        expect(outcome.code).toBe(1);
        expect(outcome.stderr).toContain("toy deploy --profile deploy --tag v1 <target>");
      }),
    );

    it.effect("under --no-input at a terminal, fails the same way, keeping the flags given", () =>
      Effect.gen(function* () {
        const outcome = yield* run(["--no-input", "deploy", "--verbose"], {
          terminal: Effect.void,
        });
        expect(outcome.code).toBe(1);
        expect(outcome.stderr).toContain(
          "toy deploy --no-input --verbose <target> --tag <image-tag>",
        );
      }),
    );

    it.effect.each([
      { flag: "--no-input", asks: false },
      { flag: "--no-input=yes", asks: false },
      { flag: "--no-input=1", asks: false },
      { flag: "--no-input=on", asks: false },
      { flag: "--no-input=y", asks: false },
      { flag: "--no-input=false", asks: true },
    ])("given $flag at a terminal: asks is $asks", ({ flag, asks }) =>
      Effect.gen(function* () {
        // Asking meets an ended input, so a question interrupts the run (130).
        const { code } = yield* run(["deploy", flag], { terminal: Effect.void });
        expect(code).toBe(asks ? 130 : 1);
      }),
    );

    it.effect.each([
      { args: ["deploy", "--tag", "v1"], usage: "toy deploy --tag v1 <target>" },
      { args: ["deploy", "--tag=v1"], usage: "toy deploy --tag=v1 <target>" },
      { args: ["deploy", "-t", "v1"], usage: "toy deploy -t v1 <target>" },
      {
        // A boolean flag takes a true or false that follows it as its value.
        args: ["deploy", "--verbose", "true"],
        usage: "toy deploy --verbose true <target> --tag <image-tag>",
      },
      {
        args: ["deploy", "staging", "--verbose"],
        usage: "toy deploy staging --verbose --tag <image-tag>",
      },
      { args: ["deploy", "--", "staging"], usage: "toy deploy --tag <image-tag> -- staging" },
    ])("$args leaves out what was given", ({ args, usage }) =>
      Effect.gen(function* () {
        const outcome = yield* run(args);
        expect(outcome.code).toBe(1);
        expect(outcome.stderr).toContain(`\n  ${usage}`);
      }),
    );

    it.effect("asked only sometimes, is named only when it is the one asked", () =>
      Effect.gen(function* () {
        const outcome = yield* run(["deploy", "production", "--tag", "v1"]);
        expect(outcome.code).toBe(1);
        expect(outcome.stderr).toContain(
          "so pass --region\n  toy deploy production --tag v1 --region <region>",
        );
      }),
    );

    it.effect("quotes a given value the shell would split or expand in the command to run", () =>
      Effect.gen(function* () {
        const outcome = yield* run(["deploy", "production", "--tag", "it's v1 $HOME"]);
        expect(outcome.code).toBe(1);
        expect(outcome.stderr).toContain(
          "toy deploy production --tag 'it'\\''s v1 $HOME' --region <region>",
        );
      }),
    );
  });

  describe("any prompt", () => {
    it.effect("with nobody to answer, fails naming the flag that answers it", () =>
      Effect.gen(function* () {
        const outcome = yield* run(["wipe"]);
        expect(outcome.code).toBe(1);
        expect(outcome.stderr).toContain("so pass --auto-confirm\n  toy wipe --auto-confirm");
      }),
    );

    it.effect("given its flag, is not asked", () =>
      Effect.gen(function* () {
        const outcome = yield* run(["wipe", "--auto-confirm"]);
        expect(outcome.code).toBe(0);
        expect(outcome.stdout).toBe("true");
      }),
    );
  });

  describe("a confirmation", () => {
    it.effect("with nobody to answer, fails with MissingInput for --auto-confirm", () =>
      Effect.gen(function* () {
        const { code, exit, stdout, stderr } = yield* Toy.run({ command: toy, args: ["erase"] });
        expect(code).toBe(1);
        const error = Exit.findErrorOption(exit).pipe(Option.getOrUndefined);
        expect(error).toBeInstanceOf(CliKitError.MissingInput);
        expect(error).toMatchObject({
          param: "auto-confirm",
          kind: "flag",
          usage: "toy erase --auto-confirm",
        });
        expect(stderr).toContain("so pass --auto-confirm\n  toy erase --auto-confirm");
        expect(stdout).toBe("");
      }),
    );

    it.effect.each([
      { given: ["--auto-confirm=false"] },
      { given: ["--auto-confirm", "false"] },
      { given: ["--no-auto-confirm"] },
    ])("given $given, suggests the flag that confirms", ({ given }) =>
      Effect.gen(function* () {
        const { code, exit } = yield* Toy.run({
          command: toy,
          args: ["erase", ...given, "--no-input"],
        });
        expect(code).toBe(1);
        const error = Exit.findErrorOption(exit).pipe(Option.getOrUndefined);
        expect(error).toBeInstanceOf(CliKitError.MissingInput);
        expect(error).toMatchObject({ usage: "toy erase --no-input --auto-confirm" });
      }),
    );

    it.effect("given its flag, is yes without asking", () =>
      Effect.gen(function* () {
        const outcome = yield* run(["erase", "--auto-confirm"]);
        expect(outcome.code).toBe(0);
        expect(outcome.stdout).toBe("true");
      }),
    );

    it.effect("answered with Enter alone, is no", () =>
      Effect.gen(function* () {
        const { code, stdout } = yield* onScreen(["erase"], press("return"));
        expect(code).toBe(0);
        expect(stdout).toBe("false");
      }),
    );

    it.effect("answered y, is yes", () =>
      Effect.gen(function* () {
        const { code, stdout } = yield* onScreen(["erase"], TestTerminal.inputText("y\n"));
        expect(code).toBe(0);
        expect(stdout).toBe("true");
      }),
    );
  });

  describe("a dry run", () => {
    it.effect.each([
      { flags: [], dryRun: false },
      { flags: ["--dry-run"], dryRun: true },
      { flags: ["--dry-run=false"], dryRun: false },
    ])("with $flags, reports the mode in the same Result shape", ({ flags, dryRun }) =>
      Effect.gen(function* () {
        const outcome = yield* run(["erase", "--auto-confirm", "--json", ...flags]);
        expect(outcome.code).toBe(0);
        expect(yield* Schema.decodeUnknownEffect(EraseResult)(JSON.parse(outcome.stdout))).toEqual({
          confirmed: true,
          dryRun,
        });
      }),
    );

    it.effect("skips confirmation with nobody to answer", () =>
      Effect.gen(function* () {
        const outcome = yield* run(["erase", "--dry-run", "--no-input", "--json"]);
        expect(outcome.code).toBe(0);
        expect(yield* Schema.decodeUnknownEffect(EraseResult)(JSON.parse(outcome.stdout))).toEqual({
          confirmed: true,
          dryRun: true,
        });
        expect(outcome.stderr).toBe("");
      }),
    );
  });

  describe("a confirmation toggle", () => {
    it.effect("given its flag, is yes without asking", () =>
      Effect.gen(function* () {
        const outcome = yield* run(["flip", "--auto-confirm"]);
        expect(outcome.code).toBe(0);
        expect(outcome.stdout).toBe("true");
      }),
    );

    it.effect.each([
      { keys: "Enter alone", pressed: ["return"], answer: "false" },
      { keys: "y, then Enter", pressed: ["y", "return"], answer: "false" },
      { keys: "left, then Enter", pressed: ["left", "return"], answer: "true" },
      { keys: "tab, then Enter", pressed: ["tab", "return"], answer: "true" },
    ])("answered with $keys, is $answer", ({ pressed, answer }) =>
      Effect.gen(function* () {
        const { code, stdout } = yield* onScreen(["flip"], press(...pressed));
        expect(code).toBe(0);
        expect(stdout).toBe(answer);
      }),
    );
  });

  describe("a typed confirmation", () => {
    it.effect("given its flag, is yes without asking", () =>
      Effect.gen(function* () {
        const outcome = yield* run(["typed", "--auto-confirm"]);
        expect(outcome.code).toBe(0);
        expect(outcome.stdout).toBe("true");
      }),
    );

    it.effect.each([
      { typed: "yes", answer: "true" },
      { typed: "no", answer: "false" },
    ])("answered $typed, is $answer", ({ typed: text, answer }) =>
      Effect.gen(function* () {
        const { code, stdout } = yield* onScreen(["typed"], TestTerminal.inputText(`${text}\n`));
        expect(code).toBe(0);
        expect(stdout).toBe(answer);
      }),
    );

    it.effect("says to type yes after its question, unstyled so Effect erases the right rows", () =>
      Effect.gen(function* () {
        const keys = TestTerminal.inputText("no\n");
        const { frames } = yield* onScreen(["typed"], keys, { colors: true });
        expect(frames[0]).toContain('Drop it? Type "yes" to confirm:');
      }),
    );

    it.effect("won't take Enter alone, even with a default given, and asks again", () =>
      Effect.gen(function* () {
        const { code, stdout } = yield* onScreen(["typed"], TestTerminal.inputText("\nno\n"));
        expect(code).toBe(0);
        expect(stdout).toBe("false");
      }),
    );

    it.effect("won't take y, and asks again", () =>
      Effect.gen(function* () {
        const { code, stdout } = yield* onScreen(
          ["typed"],
          Effect.all([
            TestTerminal.inputText("y\n"),
            TestTerminal.inputKey("backspace"),
            TestTerminal.inputText("yes\n"),
          ]),
        );
        expect(code).toBe(0);
        expect(stdout).toBe("true");
      }),
    );
  });

  /** The escape character every terminal code starts with. */
  const ESC = "\u001b";
  /** A frame as it reads, without its escape codes or the spaces that end a line. */
  const linesShown = (frame = "") =>
    frame
      .replace(new RegExp(`${ESC}\\[[0-9;?]*[A-Za-z]`, "g"), "")
      .split("\n")
      .map((line) => line.trimEnd());

  describe("a Select whose choices have descriptions", () => {
    const onFlag = Flag.Boolean("on").pipe(Flag.optional, Ask.ifMissing);
    const numberFlag = Flag.Int("number").pipe(Flag.optional, Ask.ifMissing);
    const code = (text: string) => `\u001b[36m${text}\u001b[39m`;
    const coloured = { theme: EffectPrompt.makeTheme({ colors: true }) };
    const rowsErased = (frame = "") => frame.split("\u001b[2K").length - 1;

    /** What is picked by pressing `keys`, and each frame drawn, the cursor's last aside. */
    const picking = Effect.fnUntraced(function* (options: {
      /** Each choice's title and description; its value is its place. */
      readonly choices: ReadonlyArray<readonly [title: string, description: string]>;
      readonly keys: ReadonlyArray<string>;
      readonly theme?: EffectPrompt.Theme;
    }) {
      const { choices, keys, theme = EffectPrompt.makeTheme({ colors: false }) } = options;
      const picked: Array<number> = [];
      const command = Command.make("toy", { flag: numberFlag }, () =>
        Ask.Select({
          param: numberFlag,
          provided: Option.none(),
          message: "Which?",
          choices: Effect.succeed(
            choices.map(([title, description], value) => ({ title, description, value })),
          ),
          what: "numbers",
          theme,
        }).pipe(Effect.map((value) => void picked.push(value))),
      );
      const { frames } = yield* Toy.run({
        command,
        args: [],
        machine: { terminal: press(...keys) },
      });
      return { picked, frames: frames.slice(0, -1) };
    });
    const yesNo = [
      ["yes", `runs ${code("toy go")} once`],
      ["no", "leaves it"],
    ] as const;

    it.effect("shows them all, whichever is current, and only the title picked", () =>
      Effect.gen(function* () {
        const { picked, frames } = yield* picking({ choices: yesNo, keys: ["down", "return"] });
        expect(frames.map(linesShown)).toEqual([
          ["? Which? ›", "❯ yes   runs toy go once", "  no    leaves it"],
          ["? Which? ›", "  yes   runs toy go once", "❯ no    leaves it"],
          ["✔ Which? …  no", ""],
        ]);
        expect(picked).toEqual([1]);
      }),
    );

    it.effect("draws titles bold and descriptions dim, with their own styles", () =>
      Effect.gen(function* () {
        const { frames } = yield* picking({ choices: yesNo, keys: ["down"], ...coloured });
        expect(frames).toHaveLength(2);
        for (const frame of frames) {
          expect(frame).toContain(`\u001b[2mruns ${code("toy go")} once\u001b[0m`);
          expect(frame).toContain("\u001b[2mleaves it\u001b[0m");
        }
        expect(frames[0]).toContain("\u001b[1mno\u001b[0m");
        expect(frames[1]).toContain("\u001b[1myes\u001b[0m");
      }),
    );

    it.effect("stays dim after bold text in a description", () =>
      Effect.gen(function* () {
        const choices = [["yes", "a \u001b[1mbold\u001b[22m word"]] as const;
        const { frames } = yield* picking({ choices, keys: [], ...coloured });
        expect(frames[0]).toContain("\u001b[1mbold\u001b[22m\u001b[2m word");
      }),
    );

    it.effect("has no styles in a theme without colours", () =>
      Effect.gen(function* () {
        const { frames } = yield* picking({ choices: yesNo, keys: [] });
        expect(frames[0]).not.toContain("\u001b[36m");
        expect(frames[0]).not.toContain("\u001b[1m");
      }),
    );

    it.effect.each([
      { what: "wraps between words", description: `${"word ".repeat(14)}end`, second: "end" },
      { what: "breaks at a line break", description: "one\ntwo", second: "two" },
    ])("$what, under its own start, and erases what it drew", ({ description, second }) =>
      Effect.gen(function* () {
        const styled = code(description);
        const { frames } = yield* picking({
          choices: [
            ["yes", styled],
            ["no", "leaves it"],
          ],
          keys: ["down"],
          ...coloured,
        });
        expect(linesShown(frames[0])[2]).toBe(`        ${second}`);
        // The style the break fell in goes on after it.
        expect(frames[0]?.split("\n")[2]).toContain(`\u001b[36m${second}`);
        expect(rowsErased(frames[1])).toBe(4);
      }),
    );

    it.effect("lines descriptions up after a title of wide characters", () =>
      Effect.gen(function* () {
        const choices = [
          ["日本", "one"],
          ["four", "two"],
        ] as const;
        const { frames } = yield* picking({ choices, keys: [] });
        expect(linesShown(frames[0]).slice(1)).toEqual(["❯ 日本   one", "  four   two"]);
      }),
    );

    it.effect("shows the title picked when another choice has the same one", () =>
      Effect.gen(function* () {
        const choices = [
          ["a", "same"],
          ["a", "same but more"],
        ] as const;
        const { picked, frames } = yield* picking({ choices, keys: ["down", "return"] });
        expect(linesShown(frames.at(-1))).toEqual(["✔ Which? …  a", ""]);
        expect(picked).toEqual([1]);
      }),
    );

    it.effect("with more than the terminal's 24 rows, shows those around the current one", () =>
      Effect.gen(function* () {
        const choices = Array.from(
          { length: 14 },
          (_, index) => [`choice-${index}`, "word ".repeat(40).trim()] as const,
        );
        const keys = Array.from({ length: 13 }, () => "down");
        const { frames } = yield* picking({ choices, keys });
        expect(frames).toHaveLength(14);
        frames.forEach((frame, index) => {
          const lines = linesShown(frame);
          expect(lines.length).toBeLessThan(24);
          expect(lines.filter((line) => line.startsWith("❯")).join()).toContain(`choice-${index} `);
          expect(rowsErased(frames[index + 1])).toBe(index === 13 ? 0 : lines.length);
        });
      }),
    );

    it.effect("for a boolean flag, a refusal names both ways to give it", () =>
      Effect.gen(function* () {
        const ask = Ask.Select({
          param: onFlag,
          provided: Option.none(),
          message: "Sure?",
          choices: Effect.succeed([{ title: "yes", value: true }]),
          what: "answers",
        });
        const command = Command.make("toy", { flag: onFlag }, () => Effect.asVoid(ask));
        const outcome = yield* Toy.run({ command, args: [] });
        expect(outcome.code).toBe(1);
        expect(outcome.stderr).toContain("so pass --on or --no-on\n  toy <--on|--no-on>");
      }),
    );
  });

  describe("a setting toggle", () => {
    it.effect.each([
      { given: "--watch", answer: "true" },
      { given: "--no-watch", answer: "false" },
    ])("given as $given, is $answer without asking", ({ given, answer }) =>
      Effect.gen(function* () {
        const outcome = yield* run(["watch", given]);
        expect(outcome.code).toBe(0);
        expect(outcome.stdout).toBe(answer);
      }),
    );

    it.effect.each([
      { start: "off", args: [], answer: "false" },
      { start: "on", args: ["--on"], answer: "true" },
    ])("not given, answered with Enter alone, is where it starts ($start)", ({ args, answer }) =>
      Effect.gen(function* () {
        const { code, stdout } = yield* onScreen(["watch", ...args], press("return"));
        expect(code).toBe(0);
        expect(stdout).toBe(answer);
      }),
    );

    it.effect("not given, with nobody to answer, fails naming the flag", () =>
      Effect.gen(function* () {
        const outcome = yield* run(["watch"]);
        expect(outcome.code).toBe(1);
        expect(outcome.stderr).toContain("so pass --watch or --no-watch");
      }),
    );
  });

  describe("a question's parameter", () => {
    it.effect.each([{ terminal: false }, { terminal: true }])(
      "the command lacks is a defect naming it (terminal: $terminal)",
      ({ terminal }) =>
        Effect.gen(function* () {
          expect(yield* defectOf(["miswired"], terminal ? { terminal: Effect.void } : {})).toEqual(
            Option.some(new Error("asked for --stray, which the command lacks")),
          );
        }),
    );

    it.effect.each([{ terminal: false }, { terminal: true }])(
      "the command lacks is a defect for a choice too, before its choices are read (terminal: $terminal)",
      ({ terminal }) =>
        Effect.gen(function* () {
          expect(
            yield* defectOf(["miswired-pick"], terminal ? { terminal: Effect.void } : {}),
          ).toEqual(Option.some(new Error("asked for --stray, which the command lacks")));
        }),
    );

    it.effect.each([{ terminal: false }, { terminal: true }])(
      "with more than one name is a defect naming them all (terminal: $terminal)",
      ({ terminal }) =>
        Effect.gen(function* () {
          expect(
            yield* defectOf(["miswired", "--ambiguous"], terminal ? { terminal: Effect.void } : {}),
          ).toEqual(
            Option.some(new Error("asked for --this or --that, one parameter with 2 names")),
          );
        }),
    );
  });

  describe("a choice", () => {
    it.effect("missing with nobody to answer, lists the values to choose from", () =>
      Effect.gen(function* () {
        const outcome = yield* run(["pick"]);
        expect(outcome.code).toBe(1);
        expect(outcome.stderr).toContain(
          "so pass --size. Available: small, large\n  toy pick --size <size>",
        );
      }),
    );

    it.effect("with titles, lists each as its title, which the prompt shows too", () =>
      Effect.gen(function* () {
        const outcome = yield* run(["pick", "--titled"]);
        expect(outcome.code).toBe(1);
        expect(outcome.stderr).toContain(
          "so pass --size. Available: small (fits one), large (fits two)\n  toy pick --titled --size <size>",
        );
      }),
    );

    it.effect("listed as something else, is listed as that only when nobody can answer", () =>
      Effect.gen(function* () {
        const sizeFlag = Flag.String("size").pipe(Flag.optional, Ask.ifMissing);
        const command = Command.make("toy", { size: sizeFlag }, ({ size }) =>
          Effect.asVoid(
            Ask.Select({
              param: sizeFlag,
              provided: size,
              message: "Which size?",
              choices: Effect.succeed([
                {
                  title: "small",
                  value: "small",
                  description: "fits one",
                  listedAs: "small (one)",
                },
                { title: "large", value: "large", description: "fits two" },
              ]),
              what: "sizes",
            }),
          ),
        );
        const outcome = yield* Toy.run({ command, args: [] });
        expect(outcome.code).toBe(1);
        expect(outcome.stderr).toContain("so pass --size. Available: small (one), large\n");

        const machine = { terminal: press("return") };
        const asked = yield* Toy.run({ command, args: [], machine });
        expect(asked.code).toBe(0);
        expect(linesShown(asked.frames[0])).toEqual([
          "? Which size? ›",
          "❯ small   fits one",
          "  large   fits two",
        ]);
      }),
    );

    it.effect.each([{ terminal: false }, { terminal: true }])(
      "built empty, fails with EmptyChoices naming what was looked for (terminal: $terminal)",
      ({ terminal }) =>
        Effect.gen(function* () {
          const machine = terminal ? { terminal: Effect.void } : {};
          const outcome = yield* run(["pick", "--none"], machine);
          expect(outcome.code).toBe(1);
          expect(outcome.stdout).toBe("");
          expect(outcome.stderr).toContain("ERROR\n  No sizes found");
        }),
    );
  });

  describe("questions", () => {
    it.effect(
      "stand after a blank line, with none between them, and --- follows the last answer",
      () =>
        Effect.gen(function* () {
          const { code, screen } = yield* onScreen(
            ["survey"],
            TestTerminal.inputText("ada\nred\n"),
          );
          expect(code).toBe(0);
          expect(screen).toEqual([
            "stderr ",
            "prompt",
            "stderr The colour goes on the badge.",
            "prompt",
            "stderr ---",
            "stdout ada red",
          ]);
        }),
    );

    it.effect("are followed by --- before the ERROR of a failure", () =>
      Effect.gen(function* () {
        const { code, screen, stdout } = yield* onScreen(
          ["survey", "--fail", "--name", "ada"],
          TestTerminal.inputText("red\n"),
        );
        expect(code).toBe(1);
        // Effect's own formatter starts an error with a blank line, question or not.
        expect(screen.slice(-2)).toEqual(["stderr ---", "stderr \nERROR\n  the toy won't paint"]);
        expect(stdout).toBe("");
      }),
    );

    it.effect("under --json leave stdout exactly the Result", () =>
      Effect.gen(function* () {
        const { code, screen, stdout } = yield* onScreen(
          ["survey", "--json"],
          TestTerminal.inputText("ada\nred\n"),
        );
        expect(code).toBe(0);
        expect(stdout).toBe('{\n  "name": "ada",\n  "colour": "red"\n}');
        expect(screen.at(-2)).toBe("stderr ---");
      }),
    );

    it.effect.each([
      { args: ["survey", "--name", "ada", "--colour", "red"], code: 0 },
      { args: ["survey", "--name", "ada", "--colour", "red", "--fail"], code: 1 },
    ])("not asked leave the output as it was ($args)", ({ args, code }) =>
      Effect.gen(function* () {
        const { code: exitCode, screen } = yield* onScreen(args, Effect.void);
        expect(exitCode).toBe(code);
        expect(screen).toEqual(
          code === 0 ? ["stdout ada red"] : ["stderr \nERROR\n  the toy won't paint"],
        );
      }),
    );

    it.effect("are spaced as the CLI sets: above, between, below, and around its separator", () =>
      Effect.gen(function* () {
        const { code, screen } = yield* onScreen(["survey"], TestTerminal.inputText("ada\nred\n"), {
          spacing: {
            questionTopPadding: 2,
            questionGap: 1,
            questionBottomPadding: 1,
            resultSeparator: Option.some("==="),
            resultSeparatorBottomPadding: 1,
          },
        });
        expect(code).toBe(0);
        expect(screen).toEqual([
          "stderr ",
          "stderr ",
          "prompt",
          "stderr ",
          "stderr The colour goes on the badge.",
          "prompt",
          "stderr ",
          "stderr ===",
          "stderr ",
          "stdout ada red",
        ]);
      }),
    );

    it.effect("without a separator, leave out the padding below it", () =>
      Effect.gen(function* () {
        const { screen } = yield* onScreen(
          ["survey", "--name", "ada"],
          TestTerminal.inputText("red\n"),
          {
            spacing: {
              questionBottomPadding: 1,
              resultSeparator: Option.none(),
              resultSeparatorBottomPadding: 2,
            },
          },
        );
        expect(screen.slice(-3)).toEqual(["prompt", "stderr ", "stdout ada red"]);
      }),
    );

    it.effect("with spacing and the separator turned off, print around nothing", () =>
      Effect.gen(function* () {
        const spacing = { questionTopPadding: 0, resultSeparator: Option.none() };
        const answered = yield* onScreen(["survey"], TestTerminal.inputText("ada\nred\n"), {
          spacing,
        });
        expect(answered.screen).toEqual([
          "prompt",
          "stderr The colour goes on the badge.",
          "prompt",
          "stdout ada red",
        ]);
        const failed = yield* onScreen(
          ["survey", "--fail", "--name", "ada"],
          TestTerminal.inputText("red\n"),
          {
            spacing,
          },
        );
        expect(failed.screen.at(-1)).toBe("stderr \nERROR\n  the toy won't paint");
        expect(failed.screen.at(-2)).toBe("prompt");
      }),
    );

    it.effect("quit at, after an earlier answer, leave no ---", () =>
      Effect.gen(function* () {
        const { code, screen } = yield* onScreen(["survey"], TestTerminal.inputText("ada\n"));
        expect(code).toBe(130);
        expect(screen).not.toContain("stderr ---");
      }),
    );
  });

  describe("several choices", () => {
    /** Down to the `n`th choice from the top of the prompt, past its select-all and inverse lines. */
    const toChoice = (n: number) => Array.from({ length: n + 2 }, () => "down");

    it.effect("given, are returned without asking", () =>
      Effect.gen(function* () {
        const { code, screen } = yield* onScreen(
          ["many", "--size", "small", "--size", "large"],
          Effect.void,
        );
        expect(code).toBe(0);
        expect(screen).toEqual(["stdout small,large"]);
      }),
    );

    it.effect("missing, are picked at a multi-select", () =>
      Effect.gen(function* () {
        const { code, screen } = yield* onScreen(
          ["many"],
          press(...toChoice(0), "space", "down", "down", "space", "return"),
        );
        expect(code).toBe(0);
        expect(screen).toEqual(["stderr ", "prompt", "stderr ---", "stdout small,large"]);
      }),
    );

    it.effect("with a min of 1, won't take nothing picked", () =>
      Effect.gen(function* () {
        const { code, stdout } = yield* onScreen(
          ["many"],
          press("return", ...toChoice(1), "space", "return"),
        );
        expect(code).toBe(0);
        expect(stdout).toBe("medium");
      }),
    );

    it.effect(
      "with a min of 1 and nobody to answer, fails naming the flag and listing the choices",
      () =>
        Effect.gen(function* () {
          const outcome = yield* run(["many"]);
          expect(outcome.code).toBe(1);
          expect(outcome.stdout).toBe("");
          expect(outcome.stderr).toContain(
            "so pass --size. Available: small, medium, large\n  toy many --size <size>...",
          );
        }),
    );

    it.effect("from a variadic argument, given, are returned without asking", () =>
      Effect.gen(function* () {
        const outcome = yield* run(["label", "a.ts", "b.ts", "--tag", "new"]);
        expect(outcome.code).toBe(0);
        expect(outcome.stdout).toBe("a.ts,b.ts new");
      }),
    );

    it.effect("from a variadic argument, missing, are picked at a multi-select", () =>
      Effect.gen(function* () {
        const { code, stdout } = yield* onScreen(
          ["label", "--tag", "old"],
          press(...toChoice(1), "space", "return"),
        );
        expect(code).toBe(0);
        expect(stdout).toBe("b.ts old");
      }),
    );

    it.effect("from a variadic argument and a repeatable flag, mix in any order", () =>
      Effect.gen(function* () {
        const outcome = yield* run(["label", "a.ts", "--tag", "new", "b.ts", "--tag", "old"]);
        expect(outcome.code).toBe(0);
        expect(outcome.stdout).toBe("a.ts,b.ts new,old");
      }),
    );

    it.effect.each([
      {
        args: ["label"],
        message: "so pass <file>. Available: a.ts, b.ts\n  toy label <file...> --tag <tag>...",
      },
      {
        args: ["label", "a.ts"],
        message: "so pass --tag. Available: new, old\n  toy label a.ts --tag <tag>...",
      },
    ])("with nobody to answer, $args names each still missing as repeatable", ({ args, message }) =>
      Effect.gen(function* () {
        const outcome = yield* run(args);
        expect(outcome.code).toBe(1);
        expect(outcome.stderr).toContain(message);
      }),
    );

    it.effect("with a min of 0, take nothing picked as none", () =>
      Effect.gen(function* () {
        const { code, stdout } = yield* onScreen(["many", "--optional", "--json"], press("return"));
        expect(code).toBe(0);
        expect(JSON.parse(stdout)).toEqual({ sizes: [] });
      }),
    );

    it.effect("with a min of 0 and nobody to answer, are none", () =>
      Effect.gen(function* () {
        const outcome = yield* run(["many", "--optional", "--json"]);
        expect(outcome.code).toBe(0);
        expect(JSON.parse(outcome.stdout)).toEqual({ sizes: [] });
        expect(outcome.stderr).toBe("");
      }),
    );

    it.effect.each([{ terminal: false }, { terminal: true }])(
      "built empty, fail with EmptyChoices (terminal: $terminal)",
      ({ terminal }) =>
        Effect.gen(function* () {
          const machine = terminal ? { terminal: Effect.void } : {};
          const outcome = yield* run(["many", "--none"], machine);
          expect(outcome.code).toBe(1);
          expect(outcome.stderr).toContain("ERROR\n  No sizes found");
        }),
    );
  });

  describe("several choices given on the command line", () => {
    it.effect("within min and max, are taken without asking", () =>
      Effect.gen(function* () {
        const outcome = yield* run(["pair", "--size", "small", "--size", "large"]);
        expect(outcome.code).toBe(0);
        expect(outcome.stdout).toBe("small,large");
      }),
    );

    it.effect.each([
      { given: ["--size", "small"], expected: "at least 2 values", count: 1 },
      {
        given: ["--size", "small", "--size", "medium", "--size", "large"],
        expected: "at most 2 values",
        count: 3,
      },
    ])(
      "outside min or max, fail as Effect's parser would ($expected)",
      ({ given, expected, count }) =>
        Effect.gen(function* () {
          const outcome = yield* run(["pair", ...given]);
          expect(outcome.code).toBe(1);
          expect(outcome.stdout).toBe("");
          expect(outcome.stderr).toContain(
            `Invalid value for flag --size: "${count} occurrences". Expected: ${expected}`,
          );
        }),
    );
  });

  describe("a failure", () => {
    it.effect("meant for people prints its message under Effect's ERROR heading, exiting 1", () =>
      Effect.gen(function* () {
        const outcome = yield* run(["refuse"]);
        expect(outcome.code).toBe(1);
        expect(outcome.stdout).toBe("");
        expect(outcome.stderr).toContain("ERROR\n  the toy won't go");
      }),
    );

    it.effect.each(["refuse", "deploy", "pick --none"])(
      "%s under --json leaves stdout empty and prints its message on stderr",
      (command) =>
        Effect.gen(function* () {
          const outcome = yield* run([...command.split(" "), "--json"]);
          expect(outcome.code).toBe(1);
          expect(outcome.stdout).toBe("");
          expect(outcome.stderr).toContain("ERROR\n  ");
        }),
    );

    it.effect("without userMessage exits 1, left to the runtime to report", () =>
      Effect.gen(function* () {
        const outcome = yield* run(["plain"]);
        expect(outcome.code).toBe(1);
        expect(outcome.stdout).toBe("");
        expect(outcome.stderr).toBe("");
      }),
    );

    it.effect("from a nested group exits 1", () =>
      Effect.gen(function* () {
        expect((yield* run(["deep", "down"])).code).toBe(1);
      }),
    );

    it.effect("declaring its own code exits with it", () =>
      Effect.gen(function* () {
        const outcome = yield* run(["teapot"]);
        expect(outcome.code).toBe(42);
        expect(outcome.stderr).toContain("short and stout");
      }),
    );

    it.effect("from the CLI's layer is printed as one from a command", () =>
      Effect.gen(function* () {
        const failing = Effect.fail(Refused.make({ what: "start" })).pipe(Layer.effectDiscard);
        const { code, stderr } = yield* Toy.run({
          command: toy.pipe(Command.provide(failing)),
          args: ["greet"],
        });
        expect(code).toBe(1);
        expect(stderr).toContain("ERROR\n  the toy won't start");
      }),
    );

    it.effect("a defect exits 1", () =>
      Effect.gen(function* () {
        const outcome = yield* run(["crash"]);
        expect(outcome.code).toBe(1);
        expect(outcome.stdout).toBe("");
      }),
    );

    it.effect("an interruption exits 130", () =>
      Effect.gen(function* () {
        const outcome = yield* run(["halt"]);
        expect(outcome.code).toBe(130);
        expect(outcome.stdout).toBe("");
      }),
    );
  });

  describe("the root", () => {
    /**
     * A directory holding `marker.txt`, with `a/b` below it, as a real path; `at` gives a path
     * inside it.
     */
    const makeTree = Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const dir = yield* fs.realPath(yield* fs.makeTempDirectoryScoped({ prefix: "clikit-" }));
      const at = (...segments: ReadonlyArray<string>) => path.join(dir, ...segments);
      yield* fs.writeFileString(at("marker.txt"), "");
      yield* fs.makeDirectory(at("a", "b"), { recursive: true });
      return { dir, at };
    });

    /** Run the toy from `cwd`, with `marker.txt` as the root marker. */
    const runFrom = (cwd: string, args: ReadonlyArray<string>) =>
      Toy.run({
        command: toy,
        args,
        rootMarker: "marker.txt",
        machine: { cwd },
      });

    it.effect("shortens the paths under it in an error's message, keeping others absolute", () =>
      Effect.gen(function* () {
        const { dir, at } = yield* makeTree;
        const outcome = yield* runFrom(at("a", "b"), [
          "lose",
          `${dir}/src/a.ts`,
          "/elsewhere/b.ts",
        ]);
        expect(outcome.code).toBe(1);
        expect(outcome.stderr).toContain("ERROR\n  lost: src/a.ts, /elsewhere/b.ts");
      }),
    );

    it.effect("without a root marker, is where the CLI ran, and shortens the paths under it", () =>
      Effect.gen(function* () {
        const { at } = yield* makeTree;
        const here = at("a");
        const runHere = (args: ReadonlyArray<string>) =>
          Toy.run({ command: toy, args, machine: { cwd: here } });
        const lost = yield* runHere(["lose", `${here}/src/a.ts`, "/elsewhere/b.ts"]);
        expect(lost.code).toBe(1);
        expect(lost.stdout).toBe("");
        const outcome = yield* runHere(["root"]);
        expect(outcome.code).toBe(0);
        expect(lost.stderr).toContain("ERROR\n  lost: src/a.ts, /elsewhere/b.ts");
        expect(outcome.stdout).toBe(here);
      }),
    );

    it.effect("leaves the command to run in CliKit's own errors as given", () =>
      Effect.gen(function* () {
        const { dir, at } = yield* makeTree;
        const outcome = yield* runFrom(at("a", "b"), ["deploy", `${dir}/x`]);
        expect(outcome.code).toBe(1);
        expect(outcome.stderr).toContain(`toy deploy ${dir}/x --tag <image-tag>`);
      }),
    );

    it.effect(
      "is found from its marker, as the nearest directory above holding it, or else where the CLI ran",
      () =>
        Effect.gen(function* () {
          const { dir, at } = yield* makeTree;
          const rootFrom = (cwd: string, rootMarker: string) =>
            Toy.run({ command: toy, args: ["root"], rootMarker, machine: { cwd } });
          const marked = yield* rootFrom(at("a", "b"), "marker.txt");
          expect(marked.code).toBe(0);
          expect(marked.stdout).toBe(dir);
          const unmarked = yield* rootFrom(at("a"), "no-such-marker.txt");
          expect(unmarked.code).toBe(0);
          expect(unmarked.stdout).toBe(at("a"));
        }),
    );

    it.effect("is found above a directory where looking for the marker fails", () =>
      Effect.gen(function* () {
        const { dir, at } = yield* makeTree;
        const fs = yield* FileSystem.FileSystem;
        yield* fs.makeDirectory(at(".toy"));
        yield* fs.writeFileString(at(".toy", "settings.json"), "");
        // A file where the marker's folder would be, so the check is an error, not a no.
        yield* fs.writeFileString(at("a", ".toy"), "");
        const machine = { cwd: at("a", "b") };
        const rootMarker = ".toy/settings.json";
        const outcome = yield* Toy.run({ command: toy, args: ["root"], rootMarker, machine });
        expect(outcome.code).toBe(0);
        expect(outcome.stdout).toBe(dir);
      }),
    );
  });

  describe("a group without a subcommand", () => {
    it.effect.each([
      { args: [], path: "toy" },
      { args: ["deep"], path: "toy deep" },
    ])("$args shows its help on stdout and exits 0", ({ args, path }) =>
      Effect.gen(function* () {
        const outcome = yield* run(args);
        expect(outcome.code).toBe(0);
        expect(outcome.stdout).toContain(`${path} <subcommand>`);
      }),
    );

    it.effect.each([
      { args: ["--help"], path: "toy" },
      { args: ["--help", "--json"], path: "toy" },
      { args: ["deep", "--help"], path: "toy deep" },
      { args: ["deep", "--help", "--json"], path: "toy deep" },
    ])("$args prints help on stdout and exits 0", ({ args, path }) =>
      Effect.gen(function* () {
        const outcome = yield* run(args);
        expect(outcome.code).toBe(0);
        expect(outcome.stdout).toContain(`${path} <subcommand>`);
      }),
    );
  });

  describe("a command line that doesn't parse", () => {
    it.effect.each([{ extra: [] }, { extra: ["--json"] }])(
      "with $extra, prints its help on stdout and its errors on stderr, exiting 1, as Effect does",
      ({ extra }) =>
        Effect.gen(function* () {
          const outcome = yield* run(["greet", "--bogus", ...extra]);
          expect(outcome.code).toBe(1);
          expect(outcome.stdout).toContain("USAGE");
          expect(outcome.stderr).toContain("--bogus");
        }),
    );
  });

  describe("--version", () => {
    it.effect("prints the version given to run", () =>
      Effect.gen(function* () {
        const outcome = yield* run(["--version"]);
        expect(outcome.code).toBe(0);
        expect(outcome.stdout).toContain("1.2.3");
      }),
    );
  });
});
