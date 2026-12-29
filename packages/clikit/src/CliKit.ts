/**
 * CliKit on Effect's own `Command.run`: two global flags, a layer, and the
 * options its entry point runs with.
 *
 * Effect prints every error that sets `userMessage`, and owns help, parse
 * errors, exit codes and interruption. CliKit adds what Effect can't: the run
 * mode (`--json` and `--no-input`), prompts that fail with the command to run
 * instead when nobody can answer, and paths shown relative to a root.
 *
 * The CLI's own services go on the root command with `Command.provide`, which
 * reaches every subcommand: a failure building them then happens inside the
 * handler, where Effect prints it like any other.
 *
 * The entry point runs the program with the platform's own `runMain`, given
 * `runMainOptions`, so that stdout holds a Result and nothing else.
 *
 * **Example** (Starting a CLI)
 *
 * ```ts
 * import * as Effect from "effect/Effect"
 * import * as Command from "effect/cli/Command"
 * import * as CliKit from "@camocado/clikit/CliKit"
 *
 * declare const cli: Command.Command<"rk", {}, {}, never, never>
 *
 * const program = Command.run(CliKit.withRunMode(cli), { version: "1.0.0" }).pipe(
 *   Effect.provide(CliKit.layer({ rootMarker: "pnpm-workspace.yaml" }))
 * )
 * ```
 *
 * @since 1.0.0
 */
import * as Cause from "effect/Cause";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Layer from "effect/Layer";
import * as Logger from "effect/Logger";
import * as Runtime from "effect/Runtime";
import * as Stdio from "effect/Stdio";
import * as Command from "effect/cli/Command";
import * as BuiltIns from "./internal/builtIns.ts";
import * as CommandToRun from "./internal/commandToRun.ts";
import * as Formatter from "./internal/formatter.ts";
import * as Ask from "./Ask.ts";
import * as AskLayer from "./internal/ask.ts";
import * as RootSearch from "./internal/root.ts";
import * as RunMode from "./internal/runMode.ts";
import * as Spacer from "./internal/spacing.ts";
import * as Style from "./Style.ts";

/**
 * The directory a CLI that works on files shows paths relative to, as a real
 * path.
 *
 * **When to use**
 *
 * Read it to show a path in a Result's text the way CliKit shows paths in
 * errors. Keep paths absolute in JSON.
 *
 * **Details**
 *
 * With a `rootMarker` given to `layer`, the nearest directory at or above the
 * current one holding the marker; without one, or when none holds it, the
 * directory the CLI was run in. CliKit strips it from the error messages
 * Effect prints.
 *
 * **Example** (Showing a path relative to the root)
 *
 * ```ts
 * import * as Effect from "effect/Effect"
 * import * as Path from "effect/Path"
 * import * as CliKit from "@camocado/clikit/CliKit"
 *
 * const show = Effect.fn("show")(function* (file: string) {
 *   const path = yield* Path.Path
 *   return path.relative(yield* CliKit.Root, file)
 * })
 * ```
 *
 * @category services
 * @since 1.0.0
 */
export class Root extends Context.Service<Root, string>()("@camocado/clikit/CliKit/Root") {}

/**
 * A file or directory that marks a root, such as `pnpm-workspace.yaml`.
 *
 * The common ones are suggested by the editor, and any other name is accepted.
 *
 * @category models
 * @since 1.0.0
 */
export type RootMarker =
  | "package.json"
  | "pnpm-workspace.yaml"
  | "tsconfig.json"
  | "vite.config.ts"
  | ".git"
  // `& {}` keeps the names above as suggestions: a bare `string` would absorb them.
  | (string & {});

/**
 * Adds the run mode to the root command: the `--json` and `--no-input` flags,
 * and the root command itself as `Ask.CommandTree`.
 *
 * **When to use**
 *
 * Apply it once, last, on the root command. A command that asks doesn't
 * compile without it, since asking needs the `CommandTree`.
 *
 * **Details**
 *
 * Effect's parser then accepts both flags on every command, and its help
 * lists them. A question reads the `CommandTree` to build the command to run
 * instead when nobody can answer.
 *
 * **Example** (The root command)
 *
 * ```ts
 * import * as Command from "effect/cli/Command"
 * import * as CliKit from "@camocado/clikit/CliKit"
 *
 * declare const pkg: Command.Command<"pkg", {}, {}, never, never>
 *
 * const cli = Command.make("rk").pipe(Command.withSubcommands([pkg]), CliKit.withRunMode)
 * ```
 *
 * @category combinators
 * @since 1.0.0
 */
export const withRunMode = <Name extends string, Input, ContextInput, E, R>(
  self: Command.Command<Name, Input, ContextInput, E, R>,
) => {
  const root = self.pipe(Command.withGlobalFlags(RunMode.settings));
  return root.pipe(
    Command.provide(Spacer.closeOnFailure),
    Command.provideSync(Ask.CommandTree, root),
  );
};

/** The services every CliKit CLI has, whatever its root. */
const base = Layer.unwrap(
  Effect.gen(function* () {
    const args = yield* (yield* Stdio.Stdio).args;
    const noInput = yield* RunMode.noInput(args);
    const environment = yield* Effect.context<Command.Environment>();
    return Layer.mergeAll(
      BuiltIns.layer,
      Style.layer,
      AskLayer.layer({
        noInput,
        buildCommandToRun: (root, asked) =>
          CommandToRun.toRun({
            root,
            builtIns: BuiltIns.flags,
            args,
            asked,
          }).pipe(Effect.provideContext(environment)),
      }).pipe(Layer.provideMerge(Spacer.layer)),
    );
  }),
);

const rooted = (options: { readonly rootMarker?: RootMarker }) =>
  (options.rootMarker === undefined ? RootSearch.here : RootSearch.find(options.rootMarker)).pipe(
    // The layer goes around `Command.run`, which prints only what fails inside it.
    Effect.tapError(Formatter.printError),
    Effect.map((root) => Layer.merge(Layer.succeed(Root, root), Formatter.layer({ root }))),
    Layer.unwrap,
  );

/**
 * CliKit's services, for a root command with `withRunMode`.
 *
 * **When to use**
 *
 * Provide it to the program `Command.run` returns. Pass a `rootMarker` when the
 * CLI works on a project from anywhere inside it, such as a monorepo.
 *
 * **Details**
 *
 * Provides `Ask`, `Style` and `Root`. Effect's built-in flags are limited to `--help`, `--version` and `--completions`. It reads the arguments from
 * `Stdio`, as `Command.run` does, to see `--no-input`.
 *
 * `Root` is the nearest directory holding the `rootMarker`, or without one
 * the directory the CLI was run in, and Effect's formatter shows error paths
 * relative to it.
 *
 * Run in a directory that has been deleted, every command fails with
 * `CliKitError.CurrentFolderDeleted`, `--help` included. The layer prints it
 * itself, as `Command.run` prints an error.
 *
 * **Example** (A CLI that works on files)
 *
 * ```ts
 * import * as CliKit from "@camocado/clikit/CliKit"
 *
 * const layer = CliKit.layer({ rootMarker: "pnpm-workspace.yaml" })
 * ```
 *
 * @category layers
 * @since 1.0.0
 */
export const layer = (
  options: {
    /** The file that marks the root; without one, the root is where the CLI ran. */
    readonly rootMarker?: RootMarker;
  } = {},
) => Layer.merge(base, rooted(options));

/**
 * Whether `runMain` would report a failure: not one that was only interrupted,
 * nor one `Command.run` has printed. Effect marks a printed error itself, not
 * the cause it is in, so the mark is read off the squashed cause.
 */
const shouldReport = (cause: Cause.Cause<unknown>) =>
  !Cause.hasInterruptsOnly(cause) && cause.pipe(Cause.squash, Runtime.getErrorReported);

/**
 * The options a CLI's entry point gives the platform's `runMain`, so a failure
 * nobody named prints its trace on stderr.
 *
 * **When to use**
 *
 * Give it to `runMain` in every CLI. On its own, `runMain` logs such a failure
 * to stdout, where a script reads the Result under `--json`.
 *
 * **Details**
 *
 * An unexpected failure is a defect, or an error with no `userMessage`. What
 * `runMain` reports, and the exit codes, stay Effect's: an error `Command.run`
 * has printed isn't printed again, and an interrupted run prints nothing.
 *
 * **Gotchas**
 *
 * The two options go together: `disableErrorReporting` keeps `runMain` from
 * printing the trace, and `teardown` prints it. With `disableErrorReporting`
 * alone, an unexpected failure shows nothing.
 *
 * **Example** (An entry point on Node)
 *
 * ```ts
 * import * as NodeRuntime from "@effect/platform-node/NodeRuntime"
 * import * as NodeServices from "@effect/platform-node/NodeServices"
 * import * as Effect from "effect/Effect"
 * import * as Layer from "effect/Layer"
 * import * as Command from "effect/cli/Command"
 * import * as CliKit from "@camocado/clikit/CliKit"
 *
 * declare const cli: Command.Command<"rk", {}, {}, never, never>
 *
 * Command.run(cli, { version: "1.0.0" }).pipe(
 *   Effect.provide(CliKit.layer().pipe(Layer.provideMerge(NodeServices.layer))),
 *   NodeRuntime.runMain(CliKit.runMainOptions)
 * )
 * ```
 *
 * @category running
 * @since 1.0.0
 */
export const runMainOptions: {
  /** Stops `runMain` logging the failure to stdout. */
  readonly disableErrorReporting: true;
  /** Logs the failure to stderr, then ends the run as Effect's `defaultTeardown` does. */
  readonly teardown: Runtime.Teardown;
} = {
  disableErrorReporting: true,
  teardown: (exit, onExit) => {
    if (Exit.isFailure(exit) && shouldReport(exit.cause)) {
      Effect.logError(exit.cause).pipe(
        Effect.provideService(Logger.LogToStderr, true),
        // An error can throw as it is printed, such as from its `message`. Thrown
        // from here, that would skip the exit code, and the run would exit 0.
        Effect.runSyncExit,
      );
    }
    Runtime.defaultTeardown(exit, onExit);
  },
};
