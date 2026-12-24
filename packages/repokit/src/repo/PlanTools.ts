/**
 * The tools that run once a plan's changes are written: which ones, in what
 * order, and whether they are left to the user.
 */
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import type * as CliKitError from "@camocado/clikit/CliKitError";
import * as Change from "@camocado/clikit/Change";
import * as Draft from "@camocado/clikit/Draft";
import * as Formatter from "@camocado/clikit/repo/Formatter";
import * as PackageManager from "@camocado/clikit/repo/PackageManager";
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
export const whenChanged = ({ change }: { readonly change: Plan.AddChange | Plan.RemoveChange }) =>
  change._tag !== "Unchanged";

/** The file a change writes, or none for a removal. */
const writtenBy = Change.Change.match({
  Create: ({ path }): ReadonlyArray<string> => [path],
  Update: ({ path }) => [path],
  Remove: () => [],
});

/**
 * Runs a planner, then queues the tools that follow it: an install when the
 * plan relinks, then a format of every file the Draft holds a write to, if any.
 *
 * **Details**
 *
 * The formatter loads the Repo's config, which can import a package by a name
 * only the install links. So when an install is left to the user, the format is
 * too.
 */
export const queueAfter = Effect.fn("PlanTools.queueAfter")(function* <A, E, R>(
  planner: Effect.Effect<A, E, R>,
  options: InstallOption & {
    /** Whether the plan adds, renames, removes or links a package. */
    readonly relinks: (plan: A) => boolean;
  },
) {
  const draft = yield* Draft.Draft;
  const packageManager = yield* PackageManager.PackageManager;
  const formatter = yield* Formatter.Formatter;
  const plan = yield* planner;
  const relinks = options.relinks(plan);
  const leaveToUser = relinks && !options.install;
  const queue = (tool: Tool, run: Effect.Effect<void, CliKitError.ProcessFailed>) =>
    draft.afterCommitAction(tool, run, { leaveToUser });
  if (relinks) {
    yield* queue("vp install", packageManager.install);
  }
  const written = (yield* draft.changes).flatMap((change) => writtenBy(change));
  if (written.length > 0) {
    yield* queue("vp fmt", formatter.format(written));
  }
  return plan;
});
