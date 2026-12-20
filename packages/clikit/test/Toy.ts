import * as NodeFs from "node:fs";
import * as NodePath from "node:path";
import { NodeServices } from "@effect/platform-node";
import { Effect, Layer } from "effect";
import { Command } from "effect/cli";
import * as CliKit from "@camocado/clikit/CliKit";
import * as Draft from "@camocado/clikit/Draft";
import * as Spacing from "@camocado/clikit/Spacing";
import * as TestCli from "@camocado/clikit/testing/TestCli";

/** Running a toy command as a CLI starts, in the directory the tests run in. */

/** The file that marks the root of the directory the tests run in. */
export const ROOT_MARKER = "package.json";
/** The root CliKit finds from here with `ROOT_MARKER` as its marker: this directory. */
const root = NodeFs.realpathSync(process.cwd());
/** `relative`, from that root. */
export const at = (relative: string) => NodePath.join(root, relative);

/** What a run sees of the machine, and the spacing its CLI sets. */
export interface Machine extends Omit<TestCli.Options, "args"> {
  /** The CLI's own spacing, given as `Spacing.layer` is; CliKit's defaults when left out. */
  readonly spacing?: Partial<Spacing.Service>;
}

/** Run `command`, as a CLI starts, on `args`. */
export const run = <Name extends string, Input, ContextInput, E, R>(options: {
  readonly command: Command.Command<Name, Input, ContextInput, E, R>;
  readonly args: ReadonlyArray<string>;
  readonly rootMarker?: string;
  readonly machine?: Machine;
}) => {
  const { command, args, rootMarker, machine: { spacing, ...machine } = {} } = options;
  const program = Command.run(CliKit.withRunMode(command), { version: "1.2.3" }).pipe(
    Effect.provide(
      CliKit.layer(rootMarker === undefined ? {} : { rootMarker }).pipe(
        Layer.provideMerge(spacing === undefined ? Layer.empty : Spacing.layer(spacing)),
      ),
    ),
  );
  return TestCli.run(program, { args, ...machine }).pipe(Effect.provide(NodeServices.layer));
};

/** What the Draft reads now, at `relative`, or `undefined` for nothing there. */
export const contentsAt = (relative: string) =>
  Effect.flatMap(Draft.Draft, (draft) =>
    Effect.flatMap(draft.exists(at(relative)), (exists) =>
      exists ? draft.readFileString(at(relative)) : Effect.undefined,
    ),
  );
