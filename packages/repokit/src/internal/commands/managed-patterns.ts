/**
 * The managed patterns as the commands that set them take them.
 */
import { Effect, Option } from "effect";
import * as Repo from "../repo/repo.ts";
import * as RepoError from "../repo/repo-error.ts";
import type * as Settings from "../repo/settings.ts";

/**
 * The managed patterns given by flag, each once; none when the flag wasn't
 * given. Fails with `RepoError.UnmanageablePattern` for one `rk` can't manage.
 *
 * @internal
 */
export const decodeGiven = Effect.fnUntraced(function* (given: ReadonlyArray<string>) {
  const [first, ...rest] = new Set(given);
  if (first === undefined) {
    return Option.none<Settings.Workspaces>();
  }
  const workspaces: Settings.Workspaces = [first, ...rest];
  const available = yield* (yield* Repo.Repo).manageablePatterns;
  const unknown = workspaces.find((pattern) => !available.includes(pattern));
  return unknown === undefined
    ? Option.some(workspaces)
    : yield* new RepoError.UnmanageablePattern({ pattern: unknown, available });
});
