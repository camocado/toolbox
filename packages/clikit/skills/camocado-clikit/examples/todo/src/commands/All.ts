/**
 * `todo all` lists the tasks of every package in the Repo
 * that has a `todo.json`, found with CliKit's Repo primitives rather than by
 * reading `pnpm-workspace.yaml` itself.
 */
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as Command from "effect/cli/Command";
import * as Output from "@camocado/clikit/Output";
import * as Style from "@camocado/clikit/Style";
import * as Repo from "@camocado/clikit/repo/Repo";
import * as Toolchain from "@camocado/clikit/repo/Toolchain";
import * as VitePlus from "@camocado/clikit/repo/VitePlus";
import * as Tasks from "../internal/tasks.ts";

/**
 * The Repo at CliKit's Root, on the `PackageManager` that `Toolchain.layer`
 * finds there, of those this CLI supports: here pnpm run through Vite+, or
 * `Pnpm.packageManager` for pnpm on its own. A Repo on another fails before the
 * command runs, naming the one it found. A command that installs or formats
 * takes `PackageManager` or `Formatter` itself, with `Layer.provideMerge` here.
 */
const RepoLive = Repo.layer.pipe(
  Layer.provide(Toolchain.layer({ packageManagers: [VitePlus.pnpm] })),
);

/** What `todo all` gives back: each package with tasks, the root's first. */
const AllResult = Schema.Struct({
  packages: Schema.Array(
    Schema.Struct({
      /** Its `package.json` name, or its folder from the root, `.` for the root itself, when it has none. */
      name: Schema.String,
      /** Its tasks, in order. */
      tasks: Tasks.Tasks,
    }),
  ),
});
/** What `todo all` gives back: each package with tasks, the root's first. */
interface AllResult extends Schema.Schema.Type<typeof AllResult> {}

/** The `all` command. */
export const all = Command.make("all", {}, () =>
  Effect.gen(function* () {
    const path = yield* Path.Path;
    const repo = yield* Repo.Repo;
    // Every package, the root's first, with its manifest read through the Draft:
    // `manifest` holds the fields CliKit decodes, `json` the whole file.
    const packages = yield* repo.packages;
    const found = yield* Effect.forEach(
      packages,
      ({ manifest, dir }) =>
        Effect.map(Tasks.read(path.join(dir, "todo.json")), (tasks) => ({
          // Its folder, from the root, for a package with no name: `.` for the root itself.
          name: manifest.name ?? (path.relative(repo.root, dir) || "."),
          tasks,
        })),
      { concurrency: 4 },
    );
    return AllResult.make({ packages: found.filter(({ tasks }) => tasks.length > 0) });
  }).pipe(
    Output.command({
      result: AllResult,
      text: ({ packages }) =>
        Effect.map(Style.Style, (style) =>
          packages.flatMap(({ name, tasks }) => [
            style.bold(name),
            ...tasks.map((task) => `  - ${style.label(task)}`),
          ]),
        ),
    }),
  ),
).pipe(
  Command.withDescription("List the tasks of every package in the Repo"),
  // On this command alone: the others work outside a Repo too.
  Command.provide(RepoLive),
);
