/**
 * Which of a Repo's files git keeps, for a CLI that reads or changes them
 * across the Repo and leaves alone what the Repo ignores.
 *
 * @since 1.0.0
 */
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import type * as PlatformError from "effect/PlatformError";
import * as CliKit from "../CliKit.ts";
import type * as CliKitError from "../CliKitError.ts";
import type * as Draft from "../Draft.ts";
import { commandsAtRoot } from "./internal/commandsAtRoot.ts";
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
 * A submodule, or a repository inside this one, is a folder among the files: it
 * is listed by its path with a `/` at the end, and none of the files in it are.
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

// `-z`, or git quotes a name that isn't plain ASCII. `--stage` lists what it tracks, with its mode.
const LS_FILES = ["git", "ls-files", "-z", "--stage", "--others", "--exclude-standard"] as const;

/** What `--stage` puts before the path of what git tracks: its mode, object and stage. */
const STAGED = /^(\d+) [\da-f]+ \d\t/;

/** The mode of a submodule, which git tracks as one entry. */
const SUBMODULE = "160000";

/**
 * The path in one entry git lists. A submodule's gets the `/` git puts after a
 * repository it doesn't track, so neither is taken for a file.
 */
const pathIn = (entry: string) => {
  const [before = "", mode] = STAGED.exec(entry) ?? [];
  return `${entry.slice(before.length)}${mode === SUBMODULE ? "/" : ""}`;
};

const make = Effect.gen(function* () {
  const root = yield* CliKit.Root;
  const path = yield* Path.Path;
  const commands = yield* commandsAtRoot;
  return Git.of({
    files: commands.output(LS_FILES, { label: "git ls-files" }).pipe(
      Effect.flatMap((output) =>
        GitFiles.present({
          root,
          listed: output
            .split("\0")
            .filter((entry) => entry !== "")
            .map(pathIn),
        }),
      ),
      Effect.provideService(Path.Path, path),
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
