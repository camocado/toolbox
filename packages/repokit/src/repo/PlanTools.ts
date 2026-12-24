/**
 * The tools that run once a plan's changes are written: the one place that
 * decides which, and whether they are left to the user.
 */
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import type * as CliKitError from "@camocado/clikit/CliKitError";
import * as Draft from "@camocado/clikit/Draft";
import * as Toolchain from "@camocado/clikit/repo/Toolchain";
import type * as Plan from "./Plan.ts";

/**
 * A tool that runs once a command's changes are written, as the operator would type it.
 */
export const Tool = Schema.Literals(["vp install", "vp fmt"]);
/**
 * A tool that runs once a command's changes are written, as the operator would type it.
 */
export type Tool = typeof Tool.Type;

/**
 * Whether a command may install once its changes are written.
 */
export interface InstallOption {
  /** `false` under `--no-install`: the install, and the format that needs it, are left to the user. */
  readonly install: boolean;
}

/** For a plan that always adds, renames or removes a package. */
export const always = () => true;

/** For a dependency plan: one that changed nothing has nothing to link. */
export const changed = ({ change }: { readonly change: Plan.AddChange | Plan.RemoveChange }) =>
  change._tag !== "Unchanged";

/**
 * Runs a planner, then queues the tools that follow it.
 *
 * **Details**
 *
 * One that relinks installs, then formats every file the Draft holds a write
 * to: the formatter loads the Repo's config, which can import a package by a
 * name only the install links. So without the install, the format is the user's
 * to run too.
 */
export const queueAfter = Effect.fn("PlanTools.queueAfter")(function* <A, E, R>(
  planner: Effect.Effect<A, E, R>,
  options: InstallOption & {
    /** Whether the plan adds, renames, removes or links a package. */
    readonly relinks: (plan: A) => boolean;
  },
) {
  const draft = yield* Draft.Draft;
  const toolchain = yield* Toolchain.Toolchain;
  const plan = yield* planner;
  const relinks = options.relinks(plan);
  const leaveToUser = relinks && !options.install;
  const queue = (tool: Tool, run: Effect.Effect<void, CliKitError.ProcessFailed>) =>
    draft.afterCommitAction(tool, run, { leaveToUser });
  if (relinks) {
    yield* queue("vp install", toolchain.install);
  }
  const written = (yield* draft.changes).flatMap((change) =>
    change._tag === "Remove" ? [] : [change.path],
  );
  if (written.length > 0 && Option.isSome(toolchain.formatter)) {
    yield* queue("vp fmt", toolchain.formatter.value.format(written));
  }
  return plan;
});
