/**
 * How commands offer packages to pick: each by the name naming it gives back,
 * shown with its path beside it, so two packages in folders of one name stay apart.
 */
import * as Effect from "effect/Effect";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as Ask from "@camocado/clikit/Ask";
import * as Members from "../../repo/Members.ts";
import * as Model from "../../repo/Model.ts";
import * as RepoError from "../../repo/RepoError.ts";
import * as Workspaces from "../../repo/Workspaces.ts";

/**
 * Packages as `Ask.Select` offers them.
 *
 * @internal
 */
export const asChoices = Effect.fnUntraced(function* <E, R>(
  listed: Effect.Effect<ReadonlyArray<Model.ListedPackage>, E, R>,
) {
  const path = yield* Path.Path;
  const { root } = yield* Members.Members;
  return (yield* listed).map((one) => {
    const description = Model.describeListed({ path, root, listed: one });
    return {
      title: one.packageName,
      value: one.packageName,
      ...(description === undefined ? {} : { description }),
      listedAs: Model.showListed({ path, root, listed: one }),
    } satisfies Ask.Choice<string>;
  });
});

/**
 * `what` the managed packages are, such as `packages`, with where they are, for
 * when there are none.
 *
 * @internal
 */
export const managed = (what: string) => `${what} in ${Workspaces.WHERE}`;

/**
 * On an `UnknownPackage` among the managed packages, fail again listing only the packages
 * the command could act on. Matched with `catchIf`: `catchTag` can't narrow
 * the caller's error type, which this leaves open.
 *
 * @internal
 */
export const listingAvailable =
  <R2>(choices: Effect.Effect<ReadonlyArray<Model.ListedPackage>, Members.LoadError, R2>) =>
  <A, E, R>(effect: Effect.Effect<A, E | RepoError.UnknownPackage, R>) =>
    effect.pipe(
      Effect.catchIf(Schema.is(RepoError.UnknownPackage), (error) =>
        Effect.gen(function* () {
          const available = yield* asChoices(choices);
          return yield* RepoError.UnknownPackage.make({
            ...error,
            available: available.map(({ listedAs }) => listedAs),
          });
        }),
      ),
    );

/**
 * The package a command acts on: the one given by its `package.json` name, or
 * else one picked from `choices`, which show each by name, with its path beside it.
 *
 * @internal
 */
export const choosePackage = Effect.fnUntraced(function* <E, R>(
  options: Omit<Ask.SelectOptions, "choices"> & {
    /** The packages to pick from, read only when no name was given. */
    readonly choices: Effect.Effect<ReadonlyArray<Model.ListedPackage>, E, R>;
  },
) {
  const name = yield* Ask.Select({ ...options, choices: asChoices(options.choices) });
  return yield* Model.decodePackageRef(name);
});
