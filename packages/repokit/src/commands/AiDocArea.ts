/**
 * `ai-doc area`, for the Repo's areas of work: `ai-doc area add` and `ai-doc area rm`.
 */
import * as Command from "effect/cli/Command";
import * as Options from "./internal/options.ts";
import { add } from "./AiDocAreaAdd.ts";
import { rm } from "./AiDocAreaRm.ts";

/** The `ai-doc area` command group. */
export const area = Command.make("area").pipe(
  Command.withDescription("Add or delete an area of work with its AI docs"),
  Options.examples([
    {
      args: 'add finance --purpose "invoices and tax. Open for anything about money."',
      description: "Add an area, work/finance/",
    },
    { args: "rm finance", description: "Delete work/finance/, once confirmed" },
  ]),
  Command.withSubcommands([add, rm]),
);
