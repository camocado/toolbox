/**
 * Reading the Repo's settings for a command, which fails when it isn't set up.
 */
import { Effect, Option } from "effect";
import { Command } from "effect/cli";
import * as Ask from "@camocado/clikit/Ask";
import * as Repo from "../repo/repo.ts";
import * as RepoError from "../repo/repo-error.ts";
import * as Settings from "../repo/settings.ts";
import * as SettingsFile from "../repo/settings-file.ts";
import { INIT } from "./init.ts";

/**
 * The Repo's settings, each one `given` in place of the file's own. Fails when
 * the Repo has none, naming the command that sets it up.
 *
 * @internal
 */
export const read = Effect.fnUntraced(function* (given?: SettingsFile.PartialSettings) {
  const { root } = yield* Repo.Repo;
  const settings = yield* SettingsFile.read(root, given);
  if (Option.isSome(settings)) {
    return settings.value;
  }
  const cli = yield* Ask.CommandTree;
  return yield* new RepoError.NotSetUp({
    path: yield* SettingsFile.pathIn(root),
    initCommand: `${cli.name} ${INIT}`,
  });
});

/**
 * Gives `command` and every command under it the Repo's settings, and fails
 * before any runs when the Repo has none, naming the command that sets it up.
 *
 * @internal
 */
export const provide = <const Name extends string, Input, ContextInput, E, R>(
  command: Command.Command<Name, Input, ContextInput, E, R>,
) => Command.provideEffect(command, Settings.Current, read().pipe(RepoError.draftFailed));
