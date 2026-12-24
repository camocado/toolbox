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
import * as Ref from "effect/Ref";
import * as Option from "effect/Option";
import * as CliKit from "@camocado/clikit/CliKit";
import type * as CliKitError from "@camocado/clikit/CliKitError";
import * as Draft from "@camocado/clikit/Draft";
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
import * as FileKinds from "./internal/fileKinds.ts";
import * as MarkdownLinks from "./MarkdownLinks.ts";
import * as Members from "./Members.ts";
import type * as Model from "./Model.ts";
import type * as RepoError from "./RepoError.ts";
import * as Plan from "./Plan.ts";
import * as Toolchain from "@camocado/clikit/repo/Toolchain";
import * as VitePlus from "@camocado/clikit/repo/VitePlus";
import * as LibraryRepo from "@camocado/clikit/repo/Repo";
import type * as Settings from "./Settings.ts";
import * as TsCompiler from "./TsCompiler.ts";
import * as SourceComments from "./SourceComments.ts";
import * as Starters from "./Starters.ts";
import * as Packages from "./Packages.ts";
import * as RepoDependencies from "./internal/repoDependencies.ts";
import * as Workspaces from "./Workspaces.ts";

/**
 * Failures reading the Repo from disk.
 */
export type LoadError = Members.LoadError;

/**
 * Whether a command may install once its changes are written.
 */
export interface InstallOption {
  /** `false` under `--no-install`: the install, and the format that needs it, are left to the user. */
  readonly install: boolean;
}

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
  /**
   * Whether the skill `name` is in the Repo, in `.agents/skills/` or
   * `.claude/skills/`. A skill installed for the user, outside it, isn't seen.
   */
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
    input: Plan.AddDependencyInput & InstallOption,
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
    input: Plan.RemoveDependencyInput & InstallOption,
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
    input: Omit<Plan.CreateInput, "starter"> & InstallOption,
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
    input: Plan.MakePublicInput & InstallOption,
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
    input: Plan.RemoveInput & InstallOption,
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
    readonly folders: ReadonlyArray<Clean.Folder>;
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
export interface Options extends Members.Options {}

const make = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const toolchain = yield* Toolchain.Toolchain;
  const git = yield* Git.Git;
  const sourceComments = yield* SourceComments.SourceComments;
  const members = yield* Members.Members;
  const { root, templatesDir } = members;
  const context = yield* Effect.context<FileSystem.FileSystem | Path.Path>();

  /** Planners and checks read this Repo's members and git, with the same platform path service the disk work uses. */
  const inRepo = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
    effect.pipe(
      Effect.provideService(Members.Members, members),
      Effect.provideService(Git.Git, git),
      Effect.provideService(Path.Path, path),
    );

  /**
   * Runs a planner, then queues the tools that follow what it held: the one
   * place that decides them. One that relinks installs, then formats what it
   * wrote: the formatter loads the Repo's config, which can import a package by
   * a name only the install links. So without the install, the format is the
   * user's to run too.
   */
  const withTools = Effect.fnUntraced(function* <A, E, R>(
    planner: Effect.Effect<A, E, R>,
    options: InstallOption & {
      /** Whether the plan adds, renames, removes or links a package. */
      readonly relinks: (plan: A) => boolean;
    },
  ) {
    const draft = yield* Draft.Draft;
    const written = yield* Ref.make<ReadonlySet<string>>(new Set());
    const recording = Draft.Draft.of({
      ...draft,
      writeFileString: (file, contents) =>
        draft
          .writeFileString(file, contents)
          .pipe(Effect.andThen(Ref.update(written, (files) => new Set([...files, file])))),
    });
    const plan = yield* planner.pipe(Effect.provideService(Draft.Draft, recording), inRepo);
    const relinks = options.relinks(plan);
    const leaveToUser = relinks && !options.install;
    const queue = (tool: Plan.Tool, run: Effect.Effect<void, CliKitError.ProcessFailed>) =>
      draft.afterCommitAction(tool, run, { leaveToUser });
    if (relinks) {
      yield* queue("vp install", toolchain.install);
    }
    const files = [...(yield* Ref.get(written))];
    if (files.length > 0 && Option.isSome(toolchain.formatter)) {
      yield* queue("vp fmt", toolchain.formatter.value.format(files));
    }
    return plan;
  });

  const always = () => true;
  /** A dependency plan that changed nothing has nothing to link. */
  const changed = ({ change }: { readonly change: Plan.AddChange | Plan.RemoveChange }) =>
    change._tag !== "Unchanged";

  return Repo.of({
    root,
    workspacePatterns: members.patterns,
    scopesInUse: inRepo(Packages.scopesInUse),
    newPackageFolders: inRepo(Workspaces.newPackageFolders),
    listedCompiler: members.at(root).pipe(
      Effect.map((member) => TsCompiler.listed(member.json)),
      Effect.withSpan("Repo.listedCompiler"),
    ),
    hasSkill: Effect.fnUntraced(function* (name) {
      const draft = yield* Draft.Draft;
      for (const folder of FileKinds.SKILL_FOLDERS) {
        // Its SKILL.md, so a link left pointing at nothing doesn't count.
        if (yield* draft.exists(path.join(root, folder, name, "SKILL.md"))) {
          return true;
        }
      }
      return false;
    }),
    missingTools: (tools) =>
      TsCompiler.missing({ root, tools }).pipe(Effect.provideContext(context)),
    privatePackages: inRepo(Packages.privatePackages),
    removablePackages: inRepo(Packages.managedPackages),
    dependencyTargets: inRepo(Packages.targetPackages),
    addableDependencies: (input) => inRepo(RepoDependencies.addChoices(input)),
    removableDependencies: (input) => inRepo(RepoDependencies.removeChoices(input)),
    check: withTools(Plan.check(), { install: true, relinks: ({ relinks }) => relinks }),
    planCreate: ({ install, ...input }) =>
      withTools(
        Starters.read({ templatesDir, kind: input.kind }).pipe(
          Effect.provideContext(context),
          Effect.flatMap((starter) => Plan.create({ ...input, starter })),
        ),
        { install, relinks: always },
      ),
    planMakePublic: ({ install, ...input }) =>
      withTools(Plan.makePublic(input).pipe(Effect.provideService(FileSystem.FileSystem, fs)), {
        install,
        relinks: always,
      }),
    planRemove: ({ install, ...input }) =>
      withTools(Plan.remove(input), { install, relinks: always }),
    planAddDependency: ({ install, ...input }) =>
      withTools(Plan.addDependency(input), { install, relinks: changed }),
    planRemoveDependency: ({ install, ...input }) =>
      withTools(Plan.removeDependency(input), { install, relinks: changed }),
    checkExamples: (options) =>
      inRepo(Examples.check(options)).pipe(
        Effect.provideService(Toolchain.Toolchain, toolchain),
        Effect.provideContext(context),
      ),
    checkDeclarations: (options) =>
      inRepo(Declarations.check(options)).pipe(
        Effect.provideService(Toolchain.Toolchain, toolchain),
        Effect.provideContext(context),
      ),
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
    Layer.provideMerge(Members.layer(options)),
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
