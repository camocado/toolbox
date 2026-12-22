/**
 * `pkg add`, `make-public`, `check` and `rm`. Each plans through the Repo,
 * which holds its changes in the Draft, then commits them. Under `--dry-run`, or
 * for `check` without `--fix`, it only reports them. All return a Result printed
 * as text or JSON.
 */
import * as Command from "effect/cli/Command";
import { add } from "./PkgAdd.ts";
import { check } from "./PkgCheck.ts";
import { makePublic } from "./PkgMakePublic.ts";
import * as Options from "./internal/options.ts";
import { rm } from "./PkgRm.ts";

const commands = [add, makePublic, check, rm];

/** The `pkg` command group. */
export const pkg = Command.make("pkg").pipe(
  Command.withDescription("Manage the repo's packages"),
  Options.examples([
    {
      args: "add @repo/widget --kind library --visibility private",
      description: "Add a private Library",
    },
    { args: "make-public @repo/widget", description: "Make it publishable to npm" },
    {
      args: "check --fix",
      description: "Fix what can be derived in every package, and list what needs a decision",
    },
    { args: "rm @repo/widget --dry-run", description: "Show what deleting it would remove" },
  ]),
  Command.withSubcommands(commands),
);
