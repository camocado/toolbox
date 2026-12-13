/**
 * Giving commands the Repo's settings, read before they run.
 */
import { Effect, Option, Path } from "effect";
import { Command } from "effect/cli";
import * as Ask from "@camocado/clikit/Ask";
import * as Repo from "../repo/Repo.ts";
import * as RepoError from "../repo/RepoError.ts";
import * as Settings from "../repo/Settings.ts";
import * as SettingsFile from "../repo/settings-file.ts";
import { INIT } from "./init.ts";

const current = Effect.gen(function* () {
  const { root } = yield* Repo.Repo;
  const settings = yield* SettingsFile.read(root);
  if (Option.isSome(settings)) {
    return settings.value;
  }
  const cli = yield* Ask.CommandTree;
  return yield* new RepoError.NotSetUp({
    path: (yield* Path.Path).join(root, Settings.FILE),
    initCommand: `${cli.name} ${INIT}`,
  });
}).pipe(RepoError.draftFailed);

/**
 * Gives `command` and every command under it the Repo's settings, and fails
 * before any runs when the Repo has none, naming the command that sets it up.
 *
 * @internal
 */
export const provide = <const Name extends string, Input, ContextInput, E, R>(
  command: Command.Command<Name, Input, ContextInput, E, R>,
) => Command.provideEffect(command, Settings.Current, current);
