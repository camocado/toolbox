/**
 * The `pkg` commands' own question: a new package's name.
 */
import { Effect } from "effect";
import * as Model from "../../repo/Model.ts";
import * as RepoError from "../../repo/RepoError.ts";
import type * as Ask from "@camocado/clikit/Ask";
import * as Options from "../options.ts";

/**
 * The question for a new package's name, `<name>`.
 *
 * @internal
 */
export const packageName: Omit<Ask.StringOptions, "provided"> = {
  message: "Package name?",
  param: Options.nameArgument,
  validate: (value) =>
    Model.decodeNewPackageName(value).pipe(
      Effect.as(value),
      Effect.mapError((error) =>
        error._tag === "InvalidScope" ? error.message : `Invalid name — ${RepoError.nameHint}`,
      ),
    ),
};
