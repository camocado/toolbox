/**
 * `ai-doc check`, for the Markdown files in the Repo's folders of AI docs, and
 * `ai-doc clean`, for the inbox, outbox and temp folders beside them.
 */
import { Command } from "effect/cli";
import { check } from "./ai-doc/check.ts";
import { clean } from "./ai-doc/clean.ts";
import * as Options from "./options.ts";

/** @internal */
export const aiDoc = Command.make("ai-doc").pipe(
  Command.withDescription(
    "Check the repo's AI docs, and clear their inbox, outbox and temp folders",
  ),
  Options.examples([
    { args: "check", description: "List the links, skill names and routers that are wrong" },
    { args: "clean --tmp", description: "Delete what is in the temp folders, once confirmed" },
  ]),
  Command.withSubcommands([check, clean]),
);
