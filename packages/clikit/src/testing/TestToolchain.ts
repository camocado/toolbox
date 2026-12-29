/**
 * A `PackageManager` and a `Formatter` that spawn no process, for testing code
 * that installs, formats, runs a tool or lists a Repo's packages.
 *
 * They read the Repo's files as pnpm does, answer a tool with what the test
 * says, and record each tool, install and format. Any answer that takes a
 * process can be made to fail once.
 *
 * @since 1.0.0
 */
import * as Context from "effect/Context";
import * as Data from "effect/Data";
import * as Effect from "effect/Effect";
import type * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Ref from "effect/Ref";
import * as Stdio from "effect/Stdio";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import * as CliKit from "../CliKit.ts";
import type * as CliKitError from "../CliKitError.ts";
import * as Formatter from "../repo/Formatter.ts";
import * as PackageManager from "../repo/PackageManager.ts";
import * as Pnpm from "../repo/Pnpm.ts";

/**
 * One thing the tools were asked to run.
 *
 * @category models
 * @since 1.0.0
 */
export type ToolCall = Data.TaggedEnum<{
  /** An install of the Repo. */
  Install: {};
  /** A format of `files`, each absolute. */
  Format: { readonly files: ReadonlyArray<string> };
  /** A run of `tool`, the program then its arguments. */
  Exec: { readonly tool: ReadonlyArray<string> };
}>;
/**
 * Builds and matches a `ToolCall`.
 *
 * @category constructors
 * @since 1.0.0
 */
export const ToolCall = Data.taggedEnum<ToolCall>();

/**
 * A failure to force on one of the tools' answers, and what it fails with.
 *
 * @category models
 * @since 1.0.0
 */
export type Failure = Data.TaggedEnum<{
  /** Of the listing of the Repo's packages. */
  Packages: { readonly error: Effect.Error<PackageManager.Service["packages"]> };
  /** Of an install. */
  Install: { readonly error: Effect.Error<PackageManager.Service["install"]> };
  /** Of a format. */
  Format: { readonly error: CliKitError.ProcessFailed };
  /** Of a tool that couldn't start, or was killed. One that ran and found errors is an answer of `exec`. */
  Exec: { readonly error: Effect.Error<ReturnType<PackageManager.Service["exec"]>> };
}>;
/**
 * Builds and matches a `Failure`.
 *
 * @category constructors
 * @since 1.0.0
 */
export const Failure = Data.taggedEnum<Failure>();

/**
 * What a test sees of the tools, and does to them, that a program can't.
 *
 * @category models
 * @since 1.0.0
 */
export interface Service {
  /** Every tool, install and format so far, in order, one that failed included. */
  readonly ran: Effect.Effect<ReadonlyArray<ToolCall>>;
  /** How many times the Repo's packages were listed. */
  readonly timesListed: Effect.Effect<number>;
  /** Makes the next use of an answer fail: see `failNext`. */
  readonly failNext: (failure: Failure) => Effect.Effect<void>;
}

/**
 * The tools a test runs on, as it controls them. Code under test uses them
 * through `PackageManager` and `Formatter`.
 *
 * **Example** (Whether a run installed)
 *
 * ```ts
 * import * as Effect from "effect/Effect"
 * import * as TestToolchain from "@camocado/clikit/testing/TestToolchain"
 *
 * const installed = Effect.gen(function* () {
 *   const { ran } = yield* TestToolchain.TestToolchain
 *   return (yield* ran).some(TestToolchain.ToolCall.$is("Install"))
 * })
 * ```
 *
 * @category services
 * @since 1.0.0
 */
export class TestToolchain extends Context.Service<TestToolchain, Service>()(
  "@camocado/clikit/testing/TestToolchain",
) {}

/**
 * What a tool answers: what it prints, and its exit code. It reads and writes
 * the disk the test runs on, as a real tool does.
 *
 * @category models
 * @since 1.0.0
 */
export type Exec = (
  tool: Parameters<PackageManager.Service["exec"]>[0],
) => Effect.Effect<PackageManager.Ran, never, FileSystem.FileSystem | Path.Path>;

/**
 * What a process would answer, which the Repo's files can't.
 *
 * @category models
 * @since 1.0.0
 */
export interface Options {
  /** The folder of each package but the root, from the root, such as `packages/widget`; none unless given. */
  readonly packages?: ReadonlyArray<string>;
  /** What a tool answers. Unless given, running one is a defect that names it. */
  readonly exec?: Exec;
}

/** What a tool answers when the test doesn't say. */
const noAnswer: Exec = (tool) =>
  Effect.die(new Error(`TestToolchain was given no \`exec\` to answer "${tool.join(" ")}"`));

/**
 * The real pnpm, for what it reads from the Repo's files: spawning a process is
 * a defect. `fresh`, as it is one value for the Repo of every test.
 */
const pnpm = Pnpm.packageManager.layer.pipe(
  Layer.provide(
    Layer.merge(Layer.mock(ChildProcessSpawner.ChildProcessSpawner, {}), Stdio.layerTest({})),
  ),
  Layer.fresh,
);

/** A failure a test sets, which `check` fails with once. */
const oneFailure = <E>() =>
  Ref.make(Option.none<E>()).pipe(
    Effect.map((next) => ({
      set: (error: E) => Ref.set(next, Option.some(error)),
      check: Ref.getAndSet(next, Option.none()).pipe(
        Effect.flatMap(Option.match({ onNone: () => Effect.void, onSome: Effect.fail })),
      ),
    })),
  );

const make = Effect.fnUntraced(function* ({ packages = [], exec = noAnswer }: Options) {
  const root = yield* CliKit.Root;
  const path = yield* Path.Path;
  const context = yield* Effect.context<FileSystem.FileSystem | Path.Path>();
  const ran = yield* Ref.make<ReadonlyArray<ToolCall>>([]);
  const timesListed = yield* Ref.make(0);
  const failures = {
    packages: yield* oneFailure<Data.TaggedEnum.Value<Failure, "Packages">["error"]>(),
    install: yield* oneFailure<Data.TaggedEnum.Value<Failure, "Install">["error"]>(),
    format: yield* oneFailure<Data.TaggedEnum.Value<Failure, "Format">["error"]>(),
    exec: yield* oneFailure<Data.TaggedEnum.Value<Failure, "Exec">["error"]>(),
  };
  const record = (call: ToolCall) => Ref.update(ran, (calls) => [...calls, call]);

  const packageManager = PackageManager.PackageManager.of({
    ...(yield* PackageManager.PackageManager),
    packages: Ref.update(timesListed, (count) => count + 1).pipe(
      Effect.andThen(failures.packages.check),
      Effect.as([root, ...packages.map((dir) => path.join(root, dir))]),
      Effect.withSpan("TestToolchain.packages"),
    ),
    install: record(ToolCall.Install()).pipe(
      Effect.andThen(failures.install.check),
      Effect.withSpan("TestToolchain.install"),
    ),
    exec: Effect.fn("TestToolchain.exec")(function* (tool) {
      yield* record(ToolCall.Exec({ tool }));
      yield* failures.exec.check;
      return yield* Effect.provideContext(exec(tool), context);
    }),
  });
  const formatter = Formatter.Formatter.of({
    name: Option.some("vp fmt"),
    format: Effect.fn("TestToolchain.format")(function* (files) {
      yield* record(ToolCall.Format({ files }));
      yield* failures.format.check;
    }),
  });
  const service = TestToolchain.of({
    ran: Ref.get(ran),
    timesListed: Ref.get(timesListed),
    failNext: Effect.fn("TestToolchain.failNext")(
      Failure.$match({
        Packages: ({ error }) => failures.packages.set(error),
        Install: ({ error }) => failures.install.set(error),
        Format: ({ error }) => failures.format.set(error),
        Exec: ({ error }) => failures.exec.set(error),
      }),
    ),
  });
  return Context.make(PackageManager.PackageManager, packageManager).pipe(
    Context.add(Formatter.Formatter, formatter),
    Context.add(TestToolchain, service),
  );
});

/**
 * A `PackageManager` and a `Formatter` for tests, for the Repo at CliKit's
 * `Root`, and the `TestToolchain` that says what they were asked to run.
 *
 * **Details**
 *
 * What pnpm reads from the Repo's files is read from them, by the code a CLI
 * runs with: the Workspace patterns, catalogs and overrides in
 * `pnpm-workspace.yaml`, through the Draft, and which tools are installed, by
 * their bins in the root's `node_modules/.bin`, from the disk.
 *
 * What takes a process comes from the test. `packages` is what every listing
 * gives, so a package a run creates is never in one, though pnpm lists it once
 * it is on the disk. `exec` is what a tool answers. An install and a format do
 * nothing but be recorded, and the formatter's name is `vp fmt`.
 *
 * **Gotchas**
 *
 * A CLI that provides `Toolchain.layer` to its own commands runs on that,
 * whatever the test has around it. Take the layer as an argument of the function
 * that makes the root command, and give this one in its place.
 *
 * A tool with no answer is a defect, which ends a run of `TestCli` with exit
 * code 1 and nothing printed: the run's `exit` names the command.
 *
 * **Example** (A Repo in memory, whose tools find nothing wrong)
 *
 * ```ts
 * import * as Effect from "effect/Effect"
 * import * as Layer from "effect/Layer"
 * import * as Path from "effect/Path"
 * import * as CliKit from "@camocado/clikit/CliKit"
 * import * as Draft from "@camocado/clikit/Draft"
 * import * as TestFileSystem from "@camocado/clikit/testing/TestFileSystem"
 * import * as TestToolchain from "@camocado/clikit/testing/TestToolchain"
 *
 * const disk = TestFileSystem.layer({
 *   files: {
 *     "/repo/pnpm-workspace.yaml": "packages: [packages/*]",
 *     "/repo/package.json": "{}",
 *     "/repo/packages/widget/package.json": '{ "name": "widget" }'
 *   }
 * })
 *
 * const tools = TestToolchain.layer({
 *   packages: ["packages/widget"],
 *   exec: () => Effect.succeed({ output: "", exitCode: 0 })
 * })
 *
 * const layer = Layer.merge(tools, Layer.fresh(Draft.layerFileSystem)).pipe(
 *   Layer.provideMerge(Layer.mergeAll(disk, Path.layer, Layer.succeed(CliKit.Root, "/repo")))
 * )
 * ```
 *
 * @category layers
 * @since 1.0.0
 */
export const layer = (
  options: Options = {},
): Layer.Layer<
  PackageManager.PackageManager | Formatter.Formatter | TestToolchain,
  never,
  CliKit.Root | FileSystem.FileSystem | Path.Path
> => Layer.effectContext(make(options)).pipe(Layer.provide(pnpm));

/**
 * Makes the next listing, install, format or run of a tool fail. The one after
 * works again.
 *
 * **Example** (An install that fails)
 *
 * ```ts
 * import * as CliKitError from "@camocado/clikit/CliKitError"
 * import * as TestToolchain from "@camocado/clikit/testing/TestToolchain"
 *
 * const error = CliKitError.ProcessExited.make({ command: "vp install", exitCode: 1 })
 * const failing = TestToolchain.failNext(TestToolchain.Failure.Install({ error }))
 * ```
 *
 * @category utils
 * @since 1.0.0
 */
export const failNext = (failure: Failure): Effect.Effect<void, never, TestToolchain> =>
  TestToolchain.use((toolchain) => toolchain.failNext(failure));
