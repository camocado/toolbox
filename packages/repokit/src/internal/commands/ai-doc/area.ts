/**
 * `ai-doc area`, for the Repo's areas of work: `ai-doc area add`.
 */
import { Command } from "effect/cli";
import * as Options from "../options.ts";
import { add } from "./area/add.ts";

/** @internal */
export const area = Command.make("area").pipe(
  Command.withDescription("Add an area of work with its AI docs"),
  Options.examples([
    {
      args: 'add finance --purpose "invoices and tax. Open for anything about money."',
      description: "Add an area, work/finance/",
    },
  ]),
  Command.withSubcommands([add]),
);
