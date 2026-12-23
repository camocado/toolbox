import type * as Option from "effect/Option";
import * as Argument from "effect/cli/Argument";
import * as Flag from "effect/cli/Flag";
import * as Ask from "@camocado/clikit/Ask";
import * as Repo from "../../../repo/Repo.ts";
import * as Workspaces from "../../../repo/Workspaces.ts";
import * as Choices from "../choices.ts";
import * as Effect from "effect/Effect";

/** @internal */
export const targetArgument = Argument.String("target").pipe(
  Argument.withDescription(
    "The package whose dependencies change, by its package.json name (prompts when omitted)",
  ),
  Argument.optional,
  Ask.ifMissing,
);

/** @internal */
export const dependencyArgument = Argument.String("dependency").pipe(
  Argument.withDescription(
    "The package it depends on, by its package.json name (prompts when omitted)",
  ),
  Argument.optional,
  Ask.ifMissing,
);

/** @internal */
export const devFlag = Flag.Boolean("dev").pipe(
  Flag.withDescription(
    "List it in devDependencies: for tests and tools only, never built against. A public CLI's go there anyway, and its bundle holds them",
  ),
  Flag.withDefault(false),
);

/** @internal */
export const peerFlag = Flag.Boolean("peer").pipe(
  Flag.withDescription("List it in peerDependencies: a package the consumer provides and shares"),
  Flag.withDefault(false),
);

/**
 * The package whose dependencies change: `<target>`, or one picked from the
 * managed packages and the apps.
 *
 * @internal
 */
export const chooseTarget = Effect.fnUntraced(function* (options: {
  readonly provided: Option.Option<string>;
  /** The question shown at the prompt. */
  readonly message: string;
}) {
  const repo = yield* Repo.Repo;
  return yield* Choices.choosePackage({
    ...options,
    param: targetArgument,
    choices: repo.dependencyTargets,
    what: `packages in ${Workspaces.WHERE_WITH_APPS}`,
  });
});
