/**
 * `ai-doc check`, for the Markdown files in the Repo's folders of AI docs.
 */
import { Command } from "effect/cli";
import { check } from "./ai-doc/check.ts";
import * as Options from "./options.ts";

/** @internal */
export const aiDoc = Command.make("ai-doc").pipe(
  Command.withDescription("Check the repo's AI docs"),
  Options.examples([
    { args: "check", description: "List the links, skill names and routers that are wrong" },
  ]),
  Command.withSubcommands([check]),
);
