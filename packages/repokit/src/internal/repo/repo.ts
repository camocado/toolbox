/**
 * The Repo the CLI is working in.
 *
 * Every operation is decided before anything is written. `check` and the
 * `plan*` methods hold their changes in the Draft, with the tools that follow
 * them queued as after-commit actions, for the command to commit; commands
 * decide in between whether to confirm. Every read goes through the Draft too,
 * so a later step of a run sees what an earlier one changed.
 */
import {
  Context,
  Effect,
  FileSystem,
  Layer,
  Path,
  type PlatformError,
  Ref,
  Schema,
  Option,
  type Stdio,
} from "effect";
import type { ChildProcessSpawner } from "effect/process";
import * as CliKit from "@camocado/clikit/CliKit";
import type * as CliKitError from "@camocado/clikit/CliKitError";
import * as Draft from "@camocado/clikit/Draft";
import type * as Json from "@camocado/clikit/Json";
import type * as TsConfig from "@camocado/clikit-repo/TsConfig";
import type * as Findings from "@camocado/clikit/Findings";
import * as AiDocs from "./ai-docs.ts";
import * as Areas from "./areas.ts";
import * as Clean from "./clean.ts";
import * as GitFiles from "./git-files.ts";
import * as Members from "./members.ts";
import * as Rename from "./rename.ts";
import type * as Model from "./model.ts";
import * as RepoError from "./repo-error.ts";
import * as Plan from "./plan.ts";
import * as Template from "@camocado/clikit-repo/Template";
import * as Toolchain from "@camocado/clikit-repo/Toolchain";
import * as VitePlus from "@camocado/clikit-repo/VitePlus";
import { Repo as LibraryRepo } from "@camocado/clikit-repo";
import * as Settings from "./settings.ts";
import { fileSystemFailed } from "./file-system.ts";
import * as Fragments from "./fragments.ts";
import * as TsCompiler from "./ts-compiler.ts";
import * as SourceFiles from "./source-files.ts";
import * as DocExamples from "./doc-examples.ts";
import * as Packages from "./packages.ts";
import * as RepoDependencies from "./repo-dependencies.ts";
import * as Workspaces from "./workspaces.ts";

/**
 * Failures reading the Repo from disk.
 *
 * @internal
 */
export type LoadError = Members.LoadError;

/**
 * Why a command that writes a public package's `build` script refuses before
 * planning: the compiler it runs isn't installed, or that can't be told.
 *
 * @internal
 */
export type CompilerRefusal = RepoError.CompilerNotInstalled | RepoError.FileSystemFailed;

/**
 * Whether a command may install once its changes are written.
 *
 * @internal
 */
export interface InstallOption {
  /** `false` under `--no-install`: the install, and the format that needs it, are left to the user. */
  readonly install: boolean;
}

/**
 * The shape of the `Repo` service.
 *
 * @internal
 */
export interface Service {
  /** Absolute path of the repo root, with symlinks resolved. */
  readonly root: string;
  /** Template names `pkg add` offers, from the templates directory the CLI gave. */
  readonly templates: Effect.Effect<ReadonlyArray<string>, RepoError.FileSystemFailed>;
  /** The template `pkg add` copies for `name`, read from disk. */
  readonly template: (
    name: string,
  ) => Effect.Effect<
    Template.Template,
    RepoError.UnknownTemplate | RepoError.FileSystemFailed | PlatformError.PlatformError
  >;
  /** The scopes the Repo's packages already use, which `init` suggests. */
  readonly scopesInUse: Effect.Effect<Packages.ScopesInUse, LoadError, Draft.Draft>;
  /** The Workspace patterns `rk` can manage, which `init` offers. */
  readonly manageablePatterns: Effect.Effect<ReadonlyArray<string>, LoadError, Draft.Draft>;
  /** `TsCompiler.listed` of the root's `package.json`, which `init` sets the compiler from. */
  readonly listedCompiler: Effect.Effect<
    ReturnType<typeof TsCompiler.listed>,
    LoadError,
    Draft.Draft
  >;
  /** `TsCompiler.missing` at the root: what a check would run that isn't installed. */
  readonly missingTools: (
    settings: TsCompiler.CompilerSettings,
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
  /** The managed packages, which `dep add` and `dep rm` may change. */
  readonly dependencyTargets: Effect.Effect<
    ReadonlyArray<Model.ListedPackage>,
    LoadError,
    Draft.Draft | Settings.Current
  >;
  /** What `dep add` offers as a dependency of `target` in `field`, by name. */
  readonly addableDependencies: (input: {
    readonly target: Model.PackageRef;
    readonly field: Plan.AddableField;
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
   * `Plan.create`, with `vp install` and `vp fmt` queued to run once the Draft
   * is committed.
   */
  readonly planCreate: (
    input: Plan.CreateInput & InstallOption,
  ) => Effect.Effect<
    Plan.Create,
    Effect.Error<ReturnType<typeof Plan.create>> | CompilerRefusal,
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
    Effect.Error<ReturnType<typeof Plan.makePublic>> | CompilerRefusal,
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
  /**
   * Typecheck the `ts` examples in the doc comments of every package's
   * `src/` with `compiler`, each as a file in its own package, with the package's
   * `tsconfig.json` and the compiler options examples need. Writes
   * nothing that outlives the check.
   */
  readonly checkExamples: (options: {
    /** The Repo's tsc-compatible compiler, such as `["effect-tsgo", "tsrs"]`. */
    readonly compiler: TsCompiler.CompilerCommand;
  }) => Effect.Effect<ExamplesChecked, LoadError | RepoError.CompilerFailed, Draft.Draft>;
  /** `AiDocs.check` over the files git doesn't ignore. */
  readonly checkAiDocs: Effect.Effect<
    AiDocs.Checked,
    CliKitError.ProcessFailed | PlatformError.PlatformError,
    Draft.Draft | Findings.Findings | Settings.Current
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
  }) => Effect.Effect<void, PlatformError.PlatformError, Draft.Draft>;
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
 * A package whose `src/` has examples in its doc comments, with how many.
 *
 * @internal
 */
export const PackageExamples = Schema.Struct({
  packageName: Schema.String,
  /** Absolute. */
  packagePath: Schema.String,
  examples: Schema.Int,
});
/**
 * A package whose `src/` has examples in its doc comments, with how many.
 *
 * @internal
 */
export interface PackageExamples extends Schema.Schema.Type<typeof PackageExamples> {}

/**
 * What `checkExamples` found: each package with examples, and every error in
 * them, in file and line order. No errors means every example typechecks.
 *
 * @internal
 */
export interface ExamplesChecked {
  readonly packages: ReadonlyArray<PackageExamples>;
  readonly failures: ReadonlyArray<RepoError.ExampleFailure>;
}

/** The directory `checkExamples` writes a package's examples into, inside it. */
const EXAMPLES_DIR_PREFIX = ".rk-docs-";

/**
 * The Repo the CLI is working in.
 *
 * @internal
 */
export class Repo extends Context.Service<Repo, Service>()("@camocado/repokit/Repo") {}

/**
 * What a CLI brings to `Repo`.
 *
 * @internal
 */
export interface Options extends Pick<Members.Options, "templatesDir"> {}

/**
 * What `make` works from.
 *
 * @internal
 */
export interface MakeOptions extends Options {
  /** Every file in the Repo git doesn't ignore, from the root. */
  readonly keptFiles: Effect.Effect<ReadonlyArray<string>, CliKitError.ProcessFailed>;
}

/**
 * Builds the `Repo` service over the Repo's `Members`.
 *
 * **Gotchas**
 *
 * `Members` tells templates from packages by its own `templatesDir`, so give
 * both the same one. `layerAt` and `layer` do.
 *
 * @internal
 */
export const make = Effect.fnUntraced(function* (options: MakeOptions) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const toolchain = yield* Toolchain.Toolchain;
  const members = yield* Members.Members;
  const { root } = members;
  const { templatesDir, keptFiles } = options;
  const context = yield* Effect.context<FileSystem.FileSystem | Path.Path>();

  /** Planners read this Repo's members, with the same platform path service the disk work uses. */
  const inRepo = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
    effect.pipe(
      Effect.provideService(Members.Members, members),
      Effect.provideService(Path.Path, path),
    );

  const packageTemplates = path.join(templatesDir, "pkg");

  /**
   * Every template directory that looks like a package. Read from disk so
   * adding a directory is all it takes to offer a new choice.
   */
  const templates = Effect.gen(function* () {
    const entries = yield* fs
      .readDirectory(packageTemplates)
      .pipe(fileSystemFailed("read", packageTemplates));
    const found: Array<string> = [];
    for (const entry of [...entries].sort()) {
      const manifest = path.join(packageTemplates, entry, "package.json");
      if (yield* fs.exists(manifest).pipe(fileSystemFailed("stat", manifest))) {
        found.push(entry);
      }
    }
    return found;
  });

  const template = Effect.fn("Repo.template")(function* (name: string) {
    const available = yield* templates;
    if (!available.includes(name)) {
      return yield* new RepoError.UnknownTemplate({ template: name, available });
    }
    const dir = path.join(packageTemplates, name);
    return yield* Template.read({ dir, skip: [...Rename.TEMPLATE_PRUNE] }).pipe(
      RepoError.draftFailed,
    );
  }, Effect.provideContext(context));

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

  /** Fails when the compiler a public package's `build` script runs isn't installed: effect-tsgo is never in it. */
  const compilerInstalled = Effect.gen(function* () {
    const { tsCompiler } = yield* Settings.Current;
    const settings = { tsCompiler, effectTsGo: false };
    const [missing] = yield* TsCompiler.missing({ root, settings }).pipe(
      Effect.provideContext(context),
    );
    if (missing !== undefined) {
      return yield* new RepoError.CompilerNotInstalled({
        tsCompiler,
        installedBy: missing.installedBy,
      });
    }
  });
  /** A dependency plan that changed nothing has nothing to link. */
  const changed = ({ change }: { readonly change: Plan.AddChange | Plan.RemoveChange }) =>
    change._tag !== "Unchanged";

  /** The examples in one package's `src/`, checked; none when it has no `src/` or `tsconfig.json`. */
  const checkPackageExamples = Effect.fn("Repo.checkPackageExamples")(function* (
    dir: string,
    compiler: TsCompiler.CompilerCommand,
  ) {
    const src = path.join(dir, "src");
    const config = path.join(dir, "tsconfig.json");
    const checkable =
      (yield* fs.exists(src).pipe(fileSystemFailed("stat", src))) &&
      (yield* fs.exists(config).pipe(fileSystemFailed("stat", config)));
    if (!checkable) {
      return { examples: 0, failures: [] };
    }
    // A run killed outright never removed its directory: this one does.
    for (const entry of yield* fs.readDirectory(dir).pipe(fileSystemFailed("read", dir))) {
      if (entry.startsWith(EXAMPLES_DIR_PREFIX)) {
        const left = path.join(dir, entry);
        yield* fs
          .remove(left, { recursive: true, force: true })
          .pipe(fileSystemFailed("remove", left));
      }
    }
    const sources = yield* SourceFiles.textsIn({
      dir: src,
      prune: new Set(["node_modules"]),
      extensions: [".ts"],
    }).pipe(Effect.provideContext(context));
    const examples = [...sources].flatMap(([file, text]) =>
      DocExamples.examplesIn(text).map((example): DocExamples.Written => ({
        source: path.join(src, file),
        example,
      })),
    );
    if (examples.length === 0) {
      return { examples: 0, failures: [] };
    }
    return yield* Effect.scoped(
      Effect.gen(function* () {
        const tmp = yield* fs
          .makeTempDirectoryScoped({ directory: dir, prefix: EXAMPLES_DIR_PREFIX })
          .pipe(fileSystemFailed("write", dir));
        const written = new Map<string, DocExamples.Written>();
        for (const [index, one] of examples.entries()) {
          const file = path.join(tmp, `example-${index + 1}.ts`);
          yield* fs.writeFileString(file, one.example.code).pipe(fileSystemFailed("write", file));
          written.set(file, one);
        }
        const project = path.join(tmp, "tsconfig.json");
        // Its own compilerOptions override those of the config it extends.
        const tsconfig = {
          extends: config,
          compilerOptions: Fragments.examplesCompilerOptions,
          include: ["example-*.ts"],
        };
        yield* fs
          .writeFileString(project, JSON.stringify(tsconfig, null, 2))
          .pipe(fileSystemFailed("write", project));
        const { output, exitCode } = yield* toolchain.exec([
          ...compiler,
          "-p",
          project,
          "--pretty",
          "false",
        ]);
        const failures = DocExamples.failuresIn({
          output,
          resolve: (file) => path.resolve(root, file),
          written,
          config,
        });
        // A failed run that reported nothing we can read is a failure of the tool.
        if (exitCode !== 0 && failures.length === 0) {
          return yield* new RepoError.CompilerFailed({ compiler: compiler.join(" "), exitCode });
        }
        return { examples: examples.length, failures };
      }),
    );
  });

  const checkExamples = Effect.fn("Repo.checkExamples")(function* (options: {
    readonly compiler: TsCompiler.CompilerCommand;
  }) {
    const checked = yield* Effect.forEach(
      yield* members.all,
      (member) =>
        Effect.map(checkPackageExamples(member.dir, options.compiler), (result) => ({
          member,
          ...result,
        })),
      { concurrency: 4 },
    );
    const withExamples = checked.filter((one) => one.examples > 0);
    return {
      packages: withExamples.map(({ member, examples }) => ({
        packageName: member.manifest.name ?? path.relative(root, member.dir),
        packagePath: member.dir,
        examples,
      })),
      failures: withExamples
        .flatMap((one) => one.failures)
        // By code point, not locale, so the order is the same on every machine.
        .sort(
          (a, b) =>
            (a.path < b.path ? -1 : a.path > b.path ? 1 : 0) ||
            a.line - b.line ||
            a.column - b.column,
        ),
    } satisfies ExamplesChecked;
  });

  return Repo.of({
    root,
    templates,
    template,
    scopesInUse: inRepo(Packages.scopesInUse),
    manageablePatterns: inRepo(Workspaces.manageable),
    listedCompiler: members.at(root).pipe(
      Effect.map((member) => TsCompiler.listed(member.json)),
      Effect.withSpan("Repo.listedCompiler"),
    ),
    missingTools: (settings) =>
      TsCompiler.missing({ root, settings }).pipe(Effect.provideContext(context)),
    privatePackages: inRepo(Packages.privatePackages),
    removablePackages: inRepo(Packages.managedPackages),
    dependencyTargets: inRepo(Packages.managedPackages),
    addableDependencies: (input) => inRepo(RepoDependencies.addChoices(input)),
    removableDependencies: (input) => inRepo(RepoDependencies.removeChoices(input)),
    check: withTools(Plan.check(), { install: true, relinks: () => false }),
    planCreate: ({ install, ...input }) =>
      Effect.andThen(
        input.visibility === "public" ? compilerInstalled : Effect.void,
        withTools(Plan.create(input), { install, relinks: always }),
      ),
    planMakePublic: ({ install, ...input }) =>
      Effect.andThen(
        compilerInstalled,
        withTools(Plan.makePublic(input), { install, relinks: always }),
      ),
    planRemove: ({ install, ...input }) =>
      withTools(Plan.remove(input), { install, relinks: always }),
    planAddDependency: ({ install, ...input }) =>
      withTools(Plan.addDependency(input), { install, relinks: changed }),
    planRemoveDependency: ({ install, ...input }) =>
      withTools(Plan.removeDependency(input), { install, relinks: changed }),
    checkExamples,
    checkAiDocs: inRepo(AiDocs.check({ root, keptFiles })),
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
 * `Toolchain` given.
 *
 * @internal
 */
export const layerAt = ({ root, ...options }: RootOptions) =>
  Layer.effect(
    Repo,
    Effect.gen(function* () {
      const context = yield* Effect.context<
        ChildProcessSpawner.ChildProcessSpawner | Stdio.Stdio
      >();
      const keptFiles = Effect.provideContext(GitFiles.keptIn(root), context);
      return yield* make({ ...options, keptFiles });
    }),
  ).pipe(
    Layer.provideMerge(Members.layerFileSystem(options)),
    Layer.provide(LibraryRepo.layer),
    Layer.provide(Layer.succeed(CliKit.Root, root)),
  );

/**
 * The tools repokit works with. Vite+ is its own choice of formatter, so it is
 * run whether or not the Repo has it installed yet.
 *
 * @internal
 */
export const toolchain = Toolchain.layer({
  packageManagers: [VitePlus.pnpm],
  formatters: [{ ...VitePlus.formatter, detect: () => Effect.succeed(true) }],
});

/**
 * The file that marks a Repo root, and so what a Repo is: a pnpm workspace,
 * which `pnpm ls` reads its members from.
 *
 * **Details**
 *
 * Only a monorepo is a Repo. CliKit's `Root` is found from it, and `layer`
 * checks the root holds it.
 *
 * @internal
 */
export const ROOT_MARKER = "pnpm-workspace.yaml";

/**
 * The Repo containing the current directory, at CliKit's `Root`, and its
 * `Members`.
 *
 * **Details**
 *
 * `Root` is the nearest directory above holding `ROOT_MARKER`, so a command works
 * from any directory in the Repo. Outside a Repo, `Root` falls back to the
 * current directory, which holds no marker, so this fails with
 * `RepoError.NoRepoRoot`.
 *
 * @internal
 */
export const layer = (options: Options) =>
  Layer.unwrap(
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const start = path.resolve();
      const root = yield* CliKit.Root;
      const marker = path.join(root, ROOT_MARKER);
      if (!(yield* fs.exists(marker).pipe(fileSystemFailed("stat", marker)))) {
        return yield* new RepoError.NoRepoRoot({ marker: ROOT_MARKER, start });
      }
      // Only now: outside a Repo, its tools can't be told, and that isn't what is wrong.
      return layerAt({ ...options, root }).pipe(Layer.provide(toolchain));
    }),
  );
