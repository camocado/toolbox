import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import type * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import type * as Path from "effect/Path";
import type * as Terminal from "effect/Terminal";
import type * as Command from "effect/cli/Command";
import type * as Param from "effect/cli/Param";
import * as EffectPrompt from "effect/cli/Prompt";
import * as TerminalCapabilities from "effect/cli/TerminalCapabilities";
import * as CliKitError from "../CliKitError.ts";
import * as Ask from "../Ask.ts";
import * as CommandToRun from "./commandToRun.ts";
import * as Spacer from "./spacing.ts";

/**
 * The parameter a question names, and the command to run instead of asking
 * it; a defect when the parameter hasn't one name or the command being run
 * lacks it, whether or not anyone could answer.
 */
const resolveAsked = (buildCommandToRun: BuildCommandToRun) =>
  Effect.fnUntraced(function* (param: Param.Any, negatable = false) {
    const named = { ...(yield* CommandToRun.onlyName(param)), negatable };
    const tree = yield* Ask.CommandTree;
    const toRun = yield* buildCommandToRun(tree, named);
    return yield* Option.match(toRun, {
      onNone: () =>
        Effect.die(new Error(`asked for ${CommandToRun.spell(named)}, which the command lacks`)),
      onSome: (usage) => Effect.succeed({ named, usage }),
    });
  });

const interactive = (buildCommandToRun: BuildCommandToRun) =>
  Layer.effect(
    Ask.Ask,
    Effect.gen(function* () {
      const context = yield* Effect.context<
        FileSystem.FileSystem | Path.Path | Terminal.Terminal
      >();
      const spacer = yield* Spacer.Spacer;
      const resolve = resolveAsked(buildCommandToRun);
      return Ask.Ask.of({
        check: (param) => resolve(param).pipe(Effect.asVoid),
        ask: Effect.fn("Ask.ask")(function* <A>(options: Ask.PromptOptions<A>) {
          yield* resolve(options.param);
          return yield* spacer.spaced(
            Effect.andThen(
              // On stderr, as all a run says beside its Result is.
              options.textBefore === undefined ? Effect.void : Console.error(options.textBefore),
              EffectPrompt.run(options.prompt).pipe(
                Effect.provideContext(context),
                Effect.catchTag("QuitError", () => Effect.interrupt),
              ),
            ),
          );
        }),
      });
    }),
  );

const nonInteractive = (buildCommandToRun: BuildCommandToRun) => {
  const resolve = resolveAsked(buildCommandToRun);
  return Layer.succeed(
    Ask.Ask,
    Ask.Ask.of({
      check: (param) => resolve(param).pipe(Effect.asVoid),
      ask: Effect.fn("Ask.ask")(function* <A>(
        options: Ask.PromptOptions<A> & {
          readonly available?: ReadonlyArray<string> | undefined;
          readonly negatable?: boolean;
        },
      ) {
        const { named, usage } = yield* resolve(options.param, options.negatable);
        return yield* CliKitError.MissingInput.make({
          param: named.name,
          kind: named.kind,
          usage,
          ...(options.available === undefined ? {} : { available: options.available }),
          ...(named.negatable === true ? { negatable: true } : {}),
        });
      }),
    }),
  );
};

/**
 * Builds the command to run instead of answering the question `asked` names,
 * from `root`.
 *
 * @internal
 */
export type BuildCommandToRun = (
  root: Command.Command.Any,
  asked: CommandToRun.Asked,
) => Effect.Effect<Option.Option<string>>;

/**
 * The `Ask` service for this run.
 *
 * **Details**
 *
 * It is interactive only when someone can answer: stdin and stdout are
 * terminals (`TerminalCapabilities.canPrompt`) and `--no-input` wasn't given.
 * `--json` only chooses the output. A program reading stdout means stdout
 * isn't a terminal, so it never sees a prompt.
 *
 * @internal
 */
export const layer = (options: {
  readonly noInput: boolean;
  readonly buildCommandToRun: BuildCommandToRun;
}) =>
  Layer.unwrap(
    Effect.gen(function* () {
      const { canPrompt } = yield* TerminalCapabilities.TerminalCapabilities;
      return canPrompt && !options.noInput
        ? interactive(options.buildCommandToRun)
        : nonInteractive(options.buildCommandToRun);
    }),
  );
