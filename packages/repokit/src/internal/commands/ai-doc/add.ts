/**
 * `ai-doc add`, for what a Repo's AI docs are made of: `ai-doc add area`.
 */
import { Command } from "effect/cli";
import * as Options from "../options.ts";
import { area } from "./add/area.ts";

/** @internal */
export const add = Command.make("add").pipe(
  Command.withDescription("Add an area of work with its AI docs"),
  Options.examples([
    {
      args: 'area finance --purpose "invoices and tax. Open for anything about money."',
      description: "Add an area, work/finance/",
    },
  ]),
  Command.withSubcommands([area]),
);
