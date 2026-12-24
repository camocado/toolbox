/**
 * The Repo the CLI is working in: the layer `rk`'s commands run with, and a
 * service some of them reach repokit's modules through: `init`, `config`,
 * `jsdoc check`, `dts check`, and `doctor` for those two. `pkg add` and
 * `pkg make-public` use it only to check that the compiler is installed.
 */
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import type * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import type * as PlatformError from "effect/PlatformError";
import * as CliKit from "@camocado/clikit/CliKit";
import type * as Draft from "@camocado/clikit/Draft";
import * as Git from "@camocado/clikit/repo/Git";
import * as Declarations from "./Declarations.ts";
import * as Examples from "./Examples.ts";
import * as Members from "./Members.ts";
import type * as RepoError from "./RepoError.ts";
import * as Toolchain from "@camocado/clikit/repo/Toolchain";
import * as VitePlus from "@camocado/clikit/repo/VitePlus";
import * as LibraryRepo from "@camocado/clikit/repo/Repo";
import * as TsCompiler from "./TsCompiler.ts";
import * as SourceComments from "./SourceComments.ts";
import * as Skills from "./Skills.ts";
import * as Templates from "./Templates.ts";
import * as Packages from "./Packages.ts";

/**
 * The shape of the `Repo` service.
 */
export interface Service {
  /** Absolute path of the repo root, with symlinks resolved. */
  readonly root: string;
  /** The Workspace patterns the Repo lists its packages with, less those that exclude. */
  readonly workspacePatterns: Effect.Effect<ReadonlyArray<string>, Members.LoadError, Draft.Draft>;
  /** The scopes the Repo's packages already use, which `init` suggests. */
  readonly scopesInUse: Effect.Effect<Packages.ScopesInUse, Members.LoadError, Draft.Draft>;
  /** `TsCompiler.listed` of the root's `package.json`, which `init` sets the compiler from. */
  readonly listedCompiler: Effect.Effect<
    ReturnType<typeof TsCompiler.listed>,
    Members.LoadError,
    Draft.Draft
  >;
  /** `Skills.has`. */
  readonly hasSkill: (
    name: string,
  ) => Effect.Effect<boolean, PlatformError.PlatformError, Draft.Draft>;
  /** `TsCompiler.missing` at the root: those of `tools` that aren't installed. */
  readonly missingTools: (
    tools: ReadonlyArray<TsCompiler.Tool>,
  ) => Effect.Effect<ReadonlyArray<TsCompiler.Tool>, RepoError.FileSystemFailed>;
  /** `Examples.check`. */
  readonly checkExamples: (options: {
    /** The Repo's tsc-compatible compiler, such as `["effect-tsgo", "tsrs"]`. */
    readonly compiler: TsCompiler.CompilerCommand;
  }) => Effect.Effect<Examples.Checked, Members.LoadError | RepoError.CompilerFailed, Draft.Draft>;
  /** `Declarations.check`. */
  readonly checkDeclarations: (options: {
    /** The compiler that built them, such as `["tsrs"]`. */
    readonly compiler: TsCompiler.CompilerCommand;
  }) => Effect.Effect<
    Declarations.Checked,
    Members.LoadError | RepoError.CompilerFailed,
    Draft.Draft
  >;
}

/**
 * The Repo the CLI is working in.
 */
export class Repo extends Context.Service<Repo, Service>()("@camocado/repokit/Repo") {}

/**
 * What a CLI brings to `Repo`.
 */
export interface Options extends Templates.Options {}

const make = Effect.gen(function* () {
  const path = yield* Path.Path;
  const toolchain = yield* Toolchain.Toolchain;
  const members = yield* Members.Members;
  const { root } = members;
  const context = yield* Effect.context<FileSystem.FileSystem | Path.Path>();

  /** Checks read this Repo's members, and run its tools, with the same platform path service the disk work uses. */
  const inRepo = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
    effect.pipe(
      Effect.provideService(Members.Members, members),
      Effect.provideService(Toolchain.Toolchain, toolchain),
      Effect.provideService(Path.Path, path),
    );

  return Repo.of({
    root,
    workspacePatterns: members.patterns,
    scopesInUse: inRepo(Packages.scopesInUse),
    listedCompiler: members.at(root).pipe(
      Effect.map((member) => TsCompiler.listed(member.json)),
      Effect.withSpan("Repo.listedCompiler"),
    ),
    hasSkill: (name) => inRepo(Skills.has({ root, name })),
    missingTools: (tools) =>
      TsCompiler.missing({ root, tools }).pipe(Effect.provideContext(context)),
    checkExamples: (options) =>
      inRepo(Examples.check(options)).pipe(Effect.provideContext(context)),
    checkDeclarations: (options) =>
      inRepo(Declarations.check(options)).pipe(Effect.provideContext(context)),
  });
});

/** What `rk`'s commands take from the context for the Repo they work in. */
export type Services =
  | Repo
  | Members.Members
  | Templates.Templates
  | Git.Git
  | Toolchain.Toolchain
  | SourceComments.SourceComments;

/** Where a Repo is, and what repokit brings to it. */
export interface RootOptions extends Options {
  /** The Repo's root, absolute. */
  readonly root: string;
}

/**
 * repokit's own part of `Services`, for the Repo rooted at `root`, which must
 * already be its root: all but the `Toolchain` it runs on, `Git` and
 * `SourceComments`.
 */
export const layerAt = ({ root, ...options }: RootOptions) =>
  Layer.effect(Repo, make).pipe(
    Layer.provideMerge(Layer.mergeAll(Members.layer, Templates.layer(options))),
    Layer.provide(LibraryRepo.layer),
    Layer.provide(Layer.succeed(CliKit.Root, root)),
  );

/**
 * The tools repokit works with. Vite+ is its own choice of formatter, so it is
 * run whether or not the Repo has it installed yet.
 */
export const toolchain = Toolchain.layer({
  packageManagers: [VitePlus.pnpm],
  formatters: [{ ...VitePlus.formatter, detect: () => Effect.succeed(true) }],
});

/**
 * The Repo at CliKit's `Root`, as each of `Services`, on the parser it has
 * installed.
 *
 * **Details**
 *
 * `Root` is the nearest folder holding the settings file, so a command works
 * from any folder in the Repo. Without one it is the current folder, which
 * `init` sets up; every other command checks for the file first.
 */
export const layer = (options: Options) =>
  CliKit.Root.pipe(
    Effect.map((root) => layerAt({ ...options, root })),
    Layer.unwrap,
    Layer.provideMerge(Layer.mergeAll(toolchain, Git.layer, SourceComments.layer)),
  );
