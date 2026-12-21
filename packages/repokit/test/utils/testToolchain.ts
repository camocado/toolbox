/**
 * A Toolchain that spawns no process, for testing code that works in a Repo:
 * it lists the members it is given, reads catalogs and overrides from the Draft
 * as pnpm does,
 * and records each install and format.
 *
 * @since 1.0.0
 */
import type * as CliKitError from "@camocado/clikit/CliKitError";
import * as Context from "effect/Context";
import * as Data from "effect/Data";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Ref from "effect/Ref";
import * as Pnpm from "@camocado/clikit/repo/Pnpm";
import * as Toolchain from "@camocado/clikit/repo/Toolchain";

/**
 * A tool that changes the Repo, as a test sees it was run.
 *
 * @category models
 * @since 1.0.0
 */
export type ToolCall = Data.TaggedEnum<{
  /** An install of the Repo. */
  Install: {};
  /** A format of `files`, each absolute. */
  Format: { readonly files: ReadonlyArray<string> };
}>;
/**
 * Builds and matches a `ToolCall`.
 *
 * @category constructors
 * @since 1.0.0
 */
export const ToolCall = Data.taggedEnum<ToolCall>();

/**
 * The shape of the `TestToolchain` service: the Toolchain, and what it was asked.
 *
 * @category models
 * @since 1.0.0
 */
export interface TestService extends Toolchain.Service {
  /** Every install and format so far, in order, one that failed included. */
  readonly ran: Effect.Effect<ReadonlyArray<ToolCall>>;
  /** How many times the members were listed. */
  readonly timesListed: Effect.Effect<number>;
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
  /** What a format ends with; it succeeds unless given. */
  readonly format?: Effect.Effect<void, CliKitError.ProcessFailed>;
}

/**
 * A `Toolchain` that spawns nothing, and the `TestToolchain` that reads what
 * it was asked to run. A typecheck finds no errors.
 *
 * **Example** (A Repo with one package)
 *
 * ```ts
 * import * as Layer from "effect/Layer"
 * import * as Repo from "#src/internal/repo/repo"
 * import * as TestToolchain from "./testToolchain.ts"
 *
 * const repo = Repo.layerAt({ root: "/repo", templatesDir: "/cli/templates" }).pipe(
 *   Layer.provideMerge(TestToolchain.layer({ root: "/repo", members: [".", "packages/widget"] }))
 * )
 * ```
 *
 * @category layers
 * @since 1.0.0
 */
export const layer = (options: Options) =>
  Layer.effectContext(
    Effect.gen(function* () {
      const { root, members = ["."], format = Effect.void } = options;
      const { patterns = ["apps/*", "packages/*"] } = options;
      const path = yield* Path.Path;
      const ran = yield* Ref.make<ReadonlyArray<ToolCall>>([]);
      const timesListed = yield* Ref.make(0);
      const record = (call: ToolCall) => Ref.update(ran, (calls) => [...calls, call]);
      const service = TestToolchain.of({
        packageManager: "pnpm",
        patterns: Effect.succeed(patterns),
        catalogs: Effect.provideService(Pnpm.packageManager.catalogs(root), Path.Path, path),
        overrides: Effect.provideService(Pnpm.packageManager.overrides(root), Path.Path, path),
        packages: Ref.update(timesListed, (count) => count + 1).pipe(
          Effect.as(members.map((dir) => path.join(root, dir))),
        ),
        install: record(ToolCall.Install()),
        exec: () => Effect.succeed({ output: "", exitCode: 0, command: "tsc" }),
        formatter: Option.some({
          name: "vp fmt",
          format: (files) => Effect.andThen(record(ToolCall.Format({ files })), format),
        }),
        ran: Ref.get(ran),
        timesListed: Ref.get(timesListed),
      });
      return Context.make(Toolchain.Toolchain, service).pipe(Context.add(TestToolchain, service));
    }),
  );
