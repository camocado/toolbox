/**
 * The Repo's settings for a command, which fails when no Repo is set up where
 * it was run. Both here look at CliKit's `Root` alone, so a command can check
 * before its Repo loads.
 */
import { Effect, Option, Path } from "effect";
import { Command } from "effect/cli";
import * as Ask from "@camocado/clikit/Ask";
import * as CliKit from "@camocado/clikit/CliKit";
import * as Draft from "@camocado/clikit/Draft";
import * as RepoError from "../repo/repo-error.ts";
import * as Settings from "../repo/settings.ts";
import * as SettingsFile from "../repo/settings-file.ts";
import { INIT } from "./init.ts";

/** The failure of a command run where no Repo is set up, naming the command that sets one up. */
const notSetUp = Effect.gen(function* () {
  const cli = yield* Ask.CommandTree;
  return yield* new RepoError.NotSetUp({
    start: (yield* Path.Path).resolve(),
    initCommand: `${cli.name} ${INIT}`,
  });
});

/**
 * The Repo's settings, each one `given` in place of the file's own. Fails when
 * the Repo has none, naming the command that sets it up.
 *
 * @internal
 */
export const read = Effect.fnUntraced(function* (given?: SettingsFile.PartialSettings) {
  const root = yield* CliKit.Root;
  const settings = yield* SettingsFile.read(root, given);
  return Option.isSome(settings) ? settings.value : yield* notSetUp;
});

/**
 * Fails `command` before it runs when the Repo has no settings file, whatever
 * is in it: for one that reads the settings itself, or needs none.
 *
 * @internal
 */
export const required = <const Name extends string, Input, ContextInput, E, R>(
  command: Command.Command<Name, Input, ContextInput, E, R>,
) =>
  Command.provideEffectDiscard(
    command,
    Effect.gen(function* () {
      const draft = yield* Draft.Draft;
      const file = yield* SettingsFile.pathIn(yield* CliKit.Root);
      if (!(yield* draft.exists(file))) {
        return yield* notSetUp;
      }
    }).pipe(RepoError.draftFailed),
  );

/**
 * Gives `command` and every command under it the Repo's settings, and fails
 * before any runs when the Repo has none, naming the command that sets it up.
 *
 * @internal
 */
export const provide = <const Name extends string, Input, ContextInput, E, R>(
  command: Command.Command<Name, Input, ContextInput, E, R>,
) => Command.provideEffect(command, Settings.Current, read().pipe(RepoError.draftFailed));
