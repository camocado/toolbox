/**
 * A Toolchain that spawns no process, for testing code that works in a Repo:
 * it lists the members it is given, reads catalogs, overrides and which tools
 * are installed as pnpm does, answers a tool with what the test says, and
 * records each tool, install and format. Any of the four can be made to fail
 * once.
 *
 * @since 1.0.0
 */
import type * as CliKitError from "@camocado/clikit/CliKitError";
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
import * as CliKit from "@camocado/clikit/CliKit";
import * as Formatter from "@camocado/clikit/repo/Formatter";
import * as PackageManager from "@camocado/clikit/repo/PackageManager";
import * as Pnpm from "@camocado/clikit/repo/Pnpm";

/**
 * What the Toolchain was asked to run, as a test sees it.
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
 * A failure to force on one of the Toolchain's answers, and what it fails with.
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
  /** Of a tool that couldn't start. One that ran and found errors is an answer of `exec`. */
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
 * The shape of the `TestToolchain` service: what the Toolchain was asked, and
 * making it fail.
 *
 * @category models
 * @since 1.0.0
 */
export interface TestService {
  /** Every tool, install and format so far, in order, one that failed included. */
  readonly ran: Effect.Effect<ReadonlyArray<ToolCall>>;
  /** How many times the members were listed. */
  readonly timesListed: Effect.Effect<number>;
  /** Makes the next use of an answer fail: see `failNext`. */
  readonly failNext: (failure: Failure) => Effect.Effect<void>;
}

/**
 * The Toolchain a test runs on, for reading what it was asked to run.
 *
 * @category services
 * @since 1.0.0
 */
export class TestToolchain extends Context.Service<TestToolchain, TestService>()(
  "@camocado/repokit/TestToolchain",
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
) => Effect.Effect<
  Pick<PackageManager.Ran, "output" | "exitCode">,
  never,
  FileSystem.FileSystem | Path.Path
>;

/**
 * How a test's Toolchain answers.
 *
 * @category models
 * @since 1.0.0
 */
export interface Options {
  /** The Repo's root, absolute. */
  readonly root: string;
  /** Each member's directory, relative to the root, which is `.`; the root alone unless given. */
  readonly members?: ReadonlyArray<string>;
  /** The Workspace patterns the Repo has; `apps/*` and `packages/*` unless given. */
  readonly patterns?: ReadonlyArray<string>;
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

/**
 * A `PackageManager` and a `Formatter` that spawn nothing, and the
 * `TestToolchain` that reads what they were asked to run. `TestRepo.layer`
 * builds a whole Repo in memory on them.
 *
 * **Example** (One package, and tools that find nothing wrong with it)
 *
 * ```ts
 * import * as Effect from "effect/Effect"
 * import * as TestToolchain from "./testToolchain.ts"
 *
 * const toolchain = TestToolchain.layer({
 *   root: "/repo",
 *   members: [".", "packages/widget"],
 *   exec: () => Effect.succeed({ output: "", exitCode: 0 })
 * })
 * ```
 *
 * @category layers
 * @since 1.0.0
 */
export const layer = (options: Options) =>
  Layer.effectContext(
    Effect.gen(function* () {
      const { root, members = ["."], exec = noAnswer } = options;
      const { patterns = ["apps/*", "packages/*"] } = options;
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
      const { name, catalogs, overrides, isInstalled } = yield* PackageManager.PackageManager;
      const packageManager = PackageManager.PackageManager.of({
        name,
        patterns: Effect.succeed(patterns),
        catalogs,
        overrides,
        isInstalled,
        packages: Ref.update(timesListed, (count) => count + 1).pipe(
          Effect.andThen(failures.packages.check),
          Effect.as(members.map((dir) => path.join(root, dir))),
        ),
        install: Effect.andThen(record(ToolCall.Install()), failures.install.check),
        exec: Effect.fnUntraced(function* (tool) {
          yield* record(ToolCall.Exec({ tool }));
          yield* failures.exec.check;
          return {
            command: tool.join(" "),
            ...(yield* Effect.provideContext(exec(tool), context)),
          };
        }),
      });
      const formatter = Formatter.Formatter.of({
        name: Option.some("vp fmt"),
        format: (files) =>
          Effect.andThen(record(ToolCall.Format({ files })), failures.format.check),
      });
      const service = TestToolchain.of({
        ran: Ref.get(ran),
        timesListed: Ref.get(timesListed),
        failNext: Failure.$match({
          Packages: ({ error }) => failures.packages.set(error),
          Install: ({ error }) => failures.install.set(error),
          Format: ({ error }) => failures.format.set(error),
          Exec: ({ error }) => failures.exec.set(error),
        }),
      });
      return Context.make(PackageManager.PackageManager, packageManager).pipe(
        Context.add(Formatter.Formatter, formatter),
        Context.add(TestToolchain, service),
      );
    }),
  ).pipe(Layer.provide(pnpm), Layer.provide(Layer.succeed(CliKit.Root, options.root)));

/**
 * Makes the Toolchain's next listing, install, format or run of a tool fail.
 * The one after works again.
 *
 * **Example** (An install that fails)
 *
 * ```ts
 * import * as CliKitError from "@camocado/clikit/CliKitError"
 * import * as TestToolchain from "./testToolchain.ts"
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
