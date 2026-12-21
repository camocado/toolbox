/**
 * `ai-doc area add` and `ai-doc area rm`, for an area, `ai-doc check`, for the Markdown files in the
 * Repo's folders of AI docs, and `ai-doc clean`, for the inbox, outbox and temp
 * folders beside them.
 */
import * as Command from "effect/cli/Command";
import { area } from "./aiDoc/area.ts";
import { check } from "./aiDoc/check.ts";
import { clean } from "./aiDoc/clean.ts";
import * as Options from "./options.ts";

/** @internal */
export const aiDoc = Command.make("ai-doc").pipe(
  Command.withDescription(
    "Check the repo's AI docs, add or delete an area of work with its own, and clear their inbox, outbox and temp folders",
  ),
  Options.examples([
    {
      args: 'area add finance --purpose "invoices and tax. Open for anything about money."',
      description: "Add an area, work/finance/",
    },
    { args: "check", description: "List the links, skill names and routers that are wrong" },
    { args: "clean --tmp", description: "Delete what is in the temp folders, once confirmed" },
  ]),
  Command.withSubcommands([area, check, clean]),
);
