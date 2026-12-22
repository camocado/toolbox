/**
 * `dep add` and `dep rm`: one package of the Repo depending on another, by
 * `workspace:`. Each plans through the Repo, which holds its changes in the
 * Draft, then commits them, or under `--dry-run` only reports them, and returns
 * a Result printed as text or JSON. Packages from npm are the package manager's.
 */
import * as Command from "effect/cli/Command";
import { add } from "./DepAdd.ts";
import { rm } from "./DepRm.ts";
import * as Options from "./internal/options.ts";

/** The `dep` command group. */
export const dep = Command.make("dep").pipe(
  Command.withDescription("Manage Repo dependencies: packages that depend on each other"),
  Options.examples([
    {
      args: "add @repo/widget @repo/core",
      description: "Depend on it at run time, and build against it",
    },
    { args: "add @repo/widget @repo/fixtures --dev", description: "Depend on it in tests only" },
    { args: "rm @repo/widget @repo/core", description: "Stop depending on it, after confirming" },
  ]),
  Command.withSubcommands([add, rm]),
);
