/**
 * The Repo the CLI is working in: the layer `rk`'s commands run with, and a
 * service some of them reach repokit's modules through. The `pkg` and `dep`
 * commands use it only to check that the compiler is installed.
 *
 * Every operation is decided before anything is written: a `plan*` method holds
 * its changes in the Draft, for the command to commit. Every read goes through
 * the Draft too, so a later step of a run sees what an earlier one changed.
 */
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import type * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import type * as PlatformError from "effect/PlatformError";
import * as CliKit from "@camocado/clikit/CliKit";
import type * as CliKitError from "@camocado/clikit/CliKitError";
import type * as Draft from "@camocado/clikit/Draft";
import * as Git from "@camocado/clikit/repo/Git";
import type * as Findings from "@camocado/clikit/Findings";
import * as AiDocs from "./AiDocs.ts";
import * as Areas from "./Areas.ts";
import * as Clean from "./Clean.ts";
import * as Declarations from "./Declarations.ts";
import * as DisableComments from "./DisableComments.ts";
import * as Examples from "./Examples.ts";
import type * as Folders from "./Folders.ts";
import * as MarkdownLinks from "./MarkdownLinks.ts";
import * as Members from "./Members.ts";
import type * as Model from "./Model.ts";
import type * as RepoError from "./RepoError.ts";
import * as Toolchain from "@camocado/clikit/repo/Toolchain";
import * as VitePlus from "@camocado/clikit/repo/VitePlus";
import * as LibraryRepo from "@camocado/clikit/repo/Repo";
import type * as Settings from "./Settings.ts";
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
  /** `AiDocs.check` over the files git keeps. */
  readonly checkAiDocs: Effect.Effect<
    AiDocs.Checked,
    CliKitError.ProcessFailed | PlatformError.PlatformError,
    Draft.Draft | Findings.Findings | Settings.Current
  >;
  /** `MarkdownLinks.check` over the files git keeps. */
  readonly checkMarkdown: Effect.Effect<
    MarkdownLinks.Checked,
    Members.LoadError,
    Draft.Draft | Findings.Findings
  >;
  /** `DisableComments.check` over the files git keeps. */
  readonly checkDisableComments: Effect.Effect<
    DisableComments.Checked,
    CliKitError.ProcessFailed | PlatformError.PlatformError,
    Draft.Draft | Findings.Findings
  >;
  /** `Areas.decodeNew` for the area a person named `input`. */
  readonly newArea: (
    input: string,
  ) => Effect.Effect<
    Areas.Area,
    RepoError.InvalidAreaName | RepoError.AlreadyExists | PlatformError.PlatformError,
    Draft.Draft
  >;
  /** `Areas.plan`. */
  readonly planAddArea: (input: {
    readonly area: Areas.Area;
    readonly purpose: Model.AreaPurpose;
  }) => Effect.Effect<
    void,
    Effect.Error<ReturnType<typeof Areas.plan>>,
    Draft.Draft | Settings.Current
  >;
  /** The areas there are, by name, which `ai-doc area rm` offers. */
  readonly areas: Effect.Effect<ReadonlyArray<string>, PlatformError.PlatformError, Draft.Draft>;
  /** `Areas.decodeExisting` for the area a person named `input`. */
  readonly existingArea: (
    input: string,
  ) => Effect.Effect<Areas.Area, RepoError.UnknownArea | PlatformError.PlatformError, Draft.Draft>;
  /** `Areas.planRemove`. */
  readonly planRemoveArea: (input: {
    readonly area: Areas.Area;
  }) => Effect.Effect<void, Effect.Error<ReturnType<typeof Areas.planRemove>>, Draft.Draft>;
  /** `Clean.plan` over the Repo's `ai-docs/` and areas. */
  readonly planClean: (input: {
    readonly folders: ReadonlyArray<Folders.Emptied>;
  }) => Effect.Effect<
    Clean.Contents,
    RepoError.FileSystemFailed | PlatformError.PlatformError,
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
  const git = yield* Git.Git;
  const sourceComments = yield* SourceComments.SourceComments;
  const members = yield* Members.Members;
  const { root } = members;
  const context = yield* Effect.context<FileSystem.FileSystem | Path.Path>();

  /** Planners and checks read this Repo's members and git, and run its tools, with the same platform path service the disk work uses. */
  const inRepo = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
    effect.pipe(
      Effect.provideService(Members.Members, members),
      Effect.provideService(Git.Git, git),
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
    checkAiDocs: inRepo(AiDocs.check({ root })),
    checkMarkdown: inRepo(MarkdownLinks.check({ root })),
    checkDisableComments: inRepo(DisableComments.check({ root })).pipe(
      Effect.provideService(SourceComments.SourceComments, sourceComments),
    ),
    newArea: (input) => inRepo(Areas.decodeNew({ root, input })),
    planAddArea: (input) => inRepo(Areas.plan({ root, ...input })),
    areas: inRepo(Areas.list(root)),
    existingArea: (input) => inRepo(Areas.decodeExisting({ root, input })),
    planRemoveArea: ({ area }) => inRepo(Areas.planRemove({ root, area })),
    planClean: ({ folders }) => Clean.plan({ root, folders }).pipe(Effect.provideContext(context)),
  });
});

/** What `rk`'s commands take from the context for the Repo they work in. */
export type Services = Repo | Members.Members | Templates.Templates | Git.Git | Toolchain.Toolchain;

/** Where a Repo is, and what repokit brings to it. */
export interface RootOptions extends Options {
  /** The Repo's root, absolute. */
  readonly root: string;
}

/**
 * The Repo rooted at `root`, which must already be its root, on the
 * `Toolchain`, `Git` and `SourceComments` given.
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
    Layer.provide(SourceComments.layer),
    Layer.provideMerge(Layer.merge(toolchain, Git.layer)),
  );
