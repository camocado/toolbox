/**
 * Which of a Repo's files git keeps, for a CLI that reads or changes them
 * across the Repo and leaves alone what the Repo ignores.
 *
 * @since 1.0.0
 */
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import type * as Path from "effect/Path";
import type * as PlatformError from "effect/PlatformError";
import type * as Stdio from "effect/Stdio";
import * as ChildProcess from "effect/process/ChildProcess";
import type * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import * as CliKit from "../CliKit.ts";
import type * as CliKitError from "../CliKitError.ts";
import type * as Draft from "../Draft.ts";
import * as Subprocess from "../Subprocess.ts";
import * as GitFiles from "./internal/gitFiles.ts";

/**
 * The shape of the `Git` service.
 *
 * @category models
 * @since 1.0.0
 */
export interface Service {
  /**
   * The files git keeps, those it tracks and new ones it doesn't ignore, each
   * from the root and separated by `/`: once each, sorted by code point, less
   * those no longer there as the run has left them, and those in a
   * `node_modules`, ignored or not. It asks git each time it runs.
   */
  readonly files: Effect.Effect<
    ReadonlyArray<string>,
    CliKitError.ProcessFailed | PlatformError.PlatformError,
    Draft.Draft
  >;
}

/**
 * What git says of the Repo a CLI is working in.
 *
 * **Gotchas**
 *
 * git reads the disk, not the Draft: a file the run has made is listed once the
 * Draft is committed, and so is the effect of a change to a `.gitignore`.
 *
 * It lists a submodule, or a repository inside this one, as its folder, and
 * none of the files in it.
 *
 * **Example** (The Repo's JSON files)
 *
 * ```ts
 * import * as Effect from "effect/Effect"
 * import * as Git from "@camocado/clikit/repo/Git"
 *
 * const jsonFiles = Effect.gen(function* () {
 *   const git = yield* Git.Git
 *   return (yield* git.files).filter((file) => file.endsWith(".json"))
 * })
 * ```
 *
 * @effect-expect-leaking Draft
 * @category services
 * @since 1.0.0
 */
export class Git extends Context.Service<Git, Service>()("@camocado/clikit/repo/Git") {}

const make = Effect.gen(function* () {
  const root = yield* CliKit.Root;
  const context = yield* Effect.context<
    ChildProcessSpawner.ChildProcessSpawner | Stdio.Stdio | Path.Path
  >();
  return Git.of({
    files: Subprocess.output({
      command: ChildProcess.make(
        "git",
        // `-z`, or git quotes a name that isn't plain ASCII.
        ["ls-files", "-z", "--cached", "--others", "--exclude-standard"],
        { cwd: root },
      ),
      label: "git ls-files",
    }).pipe(
      Effect.flatMap((output) =>
        GitFiles.present({ root, listed: output.split("\0").filter((file) => file !== "") }),
      ),
      Effect.provideContext(context),
      Effect.withSpan("Git.files"),
    ),
  });
});

/**
 * git at CliKit's `Root`, which is in a git repository, whether or not at its
 * top.
 *
 * **Details**
 *
 * Outside one, `files` fails with `ProcessExited`, and what git says of it is
 * on stderr. Without git, it fails with `ProcessNotStarted`.
 *
 * @category layers
 * @since 1.0.0
 */
export const layer = Layer.effect(Git, make);
