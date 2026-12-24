/**
 * The Repo the CLI is working in.
 *
 * Every operation is decided before anything is written. `check` and the
 * `plan*` methods hold their changes in the Draft, with the tools that follow
 * them queued as after-commit actions, for the command to commit; commands
 * decide in between whether to confirm. Every read goes through the Draft too,
 * so a later step of a run sees what an earlier one changed.
 */
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import type * as PlatformError from "effect/PlatformError";
import * as CliKit from "@camocado/clikit/CliKit";
import type * as CliKitError from "@camocado/clikit/CliKitError";
import type * as Draft from "@camocado/clikit/Draft";
import type * as Json from "@camocado/clikit/Json";
import * as Git from "@camocado/clikit/repo/Git";
import type * as TsConfig from "@camocado/clikit/repo/TsConfig";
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
import * as Plan from "./Plan.ts";
import * as PlanTools from "./PlanTools.ts";
import * as Toolchain from "@camocado/clikit/repo/Toolchain";
import * as VitePlus from "@camocado/clikit/repo/VitePlus";
import * as LibraryRepo from "@camocado/clikit/repo/Repo";
import type * as Settings from "./Settings.ts";
import * as TsCompiler from "./TsCompiler.ts";
import * as SourceComments from "./SourceComments.ts";
import * as Skills from "./Skills.ts";
import * as Templates from "./Templates.ts";
import * as Packages from "./Packages.ts";
import * as RepoDependencies from "./internal/repoDependencies.ts";
import * as Workspaces from "./Workspaces.ts";

/**
 * Failures reading the Repo from disk.
 */
export type LoadError = Members.LoadError;

/**
 * The shape of the `Repo` service.
 */
export interface Service {
  /** Absolute path of the repo root, with symlinks resolved. */
  readonly root: string;
  /** The Workspace patterns the Repo lists its packages with, less those that exclude. */
  readonly workspacePatterns: Effect.Effect<ReadonlyArray<string>, LoadError, Draft.Draft>;
  /** The scopes the Repo's packages already use, which `init` suggests. */
  readonly scopesInUse: Effect.Effect<Packages.ScopesInUse, LoadError, Draft.Draft>;
  /** The folders under `packages/` a new package can go in, which `pkg add` offers. */
  readonly newPackageFolders: Effect.Effect<ReadonlyArray<string>, LoadError, Draft.Draft>;
  /** `TsCompiler.listed` of the root's `package.json`, which `init` sets the compiler from. */
  readonly listedCompiler: Effect.Effect<
    ReturnType<typeof TsCompiler.listed>,
    LoadError,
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
  /** The private managed packages, which `pkg make-public` may convert. */
  readonly privatePackages: Effect.Effect<
    ReadonlyArray<Model.ListedPackage>,
    LoadError,
    Draft.Draft | Settings.Current
  >;
  /** The managed packages, which `pkg rm` may delete. */
  readonly removablePackages: Effect.Effect<
    ReadonlyArray<Model.ListedPackage>,
    LoadError,
    Draft.Draft | Settings.Current
  >;
  /** The managed packages and the apps, which `dep add` and `dep rm` may change. */
  readonly dependencyTargets: Effect.Effect<
    ReadonlyArray<Model.ListedPackage>,
    LoadError,
    Draft.Draft | Settings.Current
  >;
  /** What `dep add` offers as a dependency of `target` in `field`, or its default one, by name. */
  readonly addableDependencies: (input: {
    readonly target: Model.PackageRef;
    readonly field: Plan.AddableField | undefined;
  }) => Effect.Effect<
    ReadonlyArray<Model.ListedPackage>,
    LoadError | RepoError.UnknownPackage,
    Draft.Draft | Settings.Current
  >;
  /** The Repo dependencies `dep rm` offers to remove from `target`, by name. */
  readonly removableDependencies: (input: {
    readonly target: Model.PackageRef;
  }) => Effect.Effect<
    ReadonlyArray<Model.ListedPackage>,
    LoadError | RepoError.UnknownPackage,
    Draft.Draft | Settings.Current
  >;
  /**
   * `Plan.addDependency`, with `vp install` and `vp fmt` queued to run once the
   * Draft is committed, or neither when it changes nothing.
   */
  readonly planAddDependency: (
    input: Plan.AddDependencyInput & PlanTools.InstallOption,
  ) => Effect.Effect<
    Plan.AddDependency,
    Effect.Error<ReturnType<typeof Plan.addDependency>>,
    Draft.Draft | Settings.Current
  >;
  /**
   * `Plan.removeDependency`, with `vp install` and `vp fmt` queued to run once
   * the Draft is committed, or neither when it changes nothing.
   */
  readonly planRemoveDependency: (
    input: Plan.RemoveDependencyInput & PlanTools.InstallOption,
  ) => Effect.Effect<
    Plan.RemoveDependency,
    Effect.Error<ReturnType<typeof Plan.removeDependency>>,
    Draft.Draft | Settings.Current
  >;
  /**
   * `Plan.check` over the Repo as the run has left it, with `vp fmt` queued to run on
   * what it wrote to the Draft once that is committed.
   */
  readonly check: Effect.Effect<
    Plan.Checked,
    LoadError | Json.InvalidJson | TsConfig.InvalidTsConfig,
    Draft.Draft | Findings.Findings | Settings.Current
  >;
  /**
   * `Plan.create` from the kind's Starter, with `vp install` and `vp fmt`
   * queued to run once the Draft is committed.
   */
  readonly planCreate: (
    input: Omit<Plan.CreateInput, "starter"> & PlanTools.InstallOption,
  ) => Effect.Effect<
    Plan.Create,
    Effect.Error<ReturnType<typeof Plan.create>>,
    Draft.Draft | Settings.Current
  >;
  /**
   * `Plan.makePublic`, with `vp install` and `vp fmt` queued to run once the
   * Draft is committed.
   */
  readonly planMakePublic: (
    input: Plan.MakePublicInput & PlanTools.InstallOption,
  ) => Effect.Effect<
    Plan.MakePublic,
    Effect.Error<ReturnType<typeof Plan.makePublic>>,
    Draft.Draft | Settings.Current
  >;
  /**
   * `Plan.remove`, with `vp install` queued to run once the Draft is committed,
   * and `vp fmt` when removing it changed another package's files.
   */
  readonly planRemove: (
    input: Plan.RemoveInput & PlanTools.InstallOption,
  ) => Effect.Effect<
    Plan.Remove,
    Effect.Error<ReturnType<typeof Plan.remove>>,
    Draft.Draft | Settings.Current
  >;
  /** `Examples.check`. */
  readonly checkExamples: (options: {
    /** The Repo's tsc-compatible compiler, such as `["effect-tsgo", "tsrs"]`. */
    readonly compiler: TsCompiler.CompilerCommand;
  }) => Effect.Effect<Examples.Checked, LoadError | RepoError.CompilerFailed, Draft.Draft>;
  /** `Declarations.check`. */
  readonly checkDeclarations: (options: {
    /** The compiler that built them, such as `["tsrs"]`. */
    readonly compiler: TsCompiler.CompilerCommand;
  }) => Effect.Effect<Declarations.Checked, LoadError | RepoError.CompilerFailed, Draft.Draft>;
  /** `AiDocs.check` over the files git keeps. */
  readonly checkAiDocs: Effect.Effect<
    AiDocs.Checked,
    CliKitError.ProcessFailed | PlatformError.PlatformError,
    Draft.Draft | Findings.Findings | Settings.Current
  >;
  /** `MarkdownLinks.check` over the files git keeps. */
  readonly checkMarkdown: Effect.Effect<
    MarkdownLinks.Checked,
    LoadError,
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
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const toolchain = yield* Toolchain.Toolchain;
  const git = yield* Git.Git;
  const sourceComments = yield* SourceComments.SourceComments;
  const members = yield* Members.Members;
  const templates = yield* Templates.Templates;
  const { root } = members;
  const context = yield* Effect.context<FileSystem.FileSystem | Path.Path>();

  /** Planners and checks read this Repo's members, git and repokit's templates, and run its tools, with the same platform path service the disk work uses. */
  const inRepo = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
    effect.pipe(
      Effect.provideService(Members.Members, members),
      Effect.provideService(Templates.Templates, templates),
      Effect.provideService(Git.Git, git),
      Effect.provideService(Toolchain.Toolchain, toolchain),
      Effect.provideService(Path.Path, path),
    );

  return Repo.of({
    root,
    workspacePatterns: members.patterns,
    scopesInUse: inRepo(Packages.scopesInUse),
    newPackageFolders: inRepo(Workspaces.newPackageFolders),
    listedCompiler: members.at(root).pipe(
      Effect.map((member) => TsCompiler.listed(member.json)),
      Effect.withSpan("Repo.listedCompiler"),
    ),
    hasSkill: (name) => inRepo(Skills.has({ root, name })),
    missingTools: (tools) =>
      TsCompiler.missing({ root, tools }).pipe(Effect.provideContext(context)),
    privatePackages: inRepo(Packages.privatePackages),
    removablePackages: inRepo(Packages.managedPackages),
    dependencyTargets: inRepo(Packages.targetPackages),
    addableDependencies: (input) => inRepo(RepoDependencies.addChoices(input)),
    removableDependencies: (input) => inRepo(RepoDependencies.removeChoices(input)),
    check: inRepo(
      PlanTools.queueAfter(Plan.check(), { install: true, relinks: ({ relinks }) => relinks }),
    ),
    planCreate: ({ install, ...input }) =>
      inRepo(
        PlanTools.queueAfter(
          Effect.flatMap(templates.starter(input.kind), (starter) =>
            Plan.create({ ...input, starter }),
          ),
          { install, relinks: PlanTools.always },
        ),
      ),
    planMakePublic: ({ install, ...input }) =>
      inRepo(
        PlanTools.queueAfter(Plan.makePublic(input), { install, relinks: PlanTools.always }),
      ).pipe(Effect.provideService(FileSystem.FileSystem, fs)),
    planRemove: ({ install, ...input }) =>
      inRepo(PlanTools.queueAfter(Plan.remove(input), { install, relinks: PlanTools.always })),
    planAddDependency: ({ install, ...input }) =>
      inRepo(
        PlanTools.queueAfter(Plan.addDependency(input), {
          install,
          relinks: PlanTools.whenChanged,
        }),
      ),
    planRemoveDependency: ({ install, ...input }) =>
      inRepo(
        PlanTools.queueAfter(Plan.removeDependency(input), {
          install,
          relinks: PlanTools.whenChanged,
        }),
      ),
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
 * The Repo at CliKit's `Root`, and its `Members`, on git, the tools it uses and
 * the parser it has installed.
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
    Layer.provide([toolchain, Git.layer, SourceComments.layer]),
  );
