import { fileURLToPath } from "node:url";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { describe, expect, layer } from "@effect/vitest";
import * as Array from "effect/Array";
import * as Cause from "effect/Cause";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import type * as PlatformError from "effect/PlatformError";
import * as Ref from "effect/Ref";
import * as Schema from "effect/Schema";
import type * as Stdio from "effect/Stdio";
import * as Terminal from "effect/Terminal";
import * as Command from "effect/cli/Command";
import type * as CliError from "effect/cli/CliError";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import * as TestTerminal from "effect/testing/TestTerminal";
import * as CliKit from "@camocado/clikit/CliKit";
import * as Draft from "@camocado/clikit/Draft";
import * as TestCli from "@camocado/clikit/testing/TestCli";
import * as TestFileSystem from "@camocado/clikit/testing/TestFileSystem";
import * as TestPnpm from "@camocado/clikit/testing/TestPnpm";
import * as TestToolchain from "@camocado/clikit/testing/TestToolchain";
import * as CliKitError from "@camocado/clikit/CliKitError";
import * as Git from "@camocado/clikit/repo/Git";
import * as Formatter from "@camocado/clikit/repo/Formatter";
import * as PackageManager from "@camocado/clikit/repo/PackageManager";
import * as Toolchain from "@camocado/clikit/repo/Toolchain";
import * as Rk from "#src/commands/Rk";
import type * as RepoError from "#src/repo/RepoError";
import * as Settings from "#src/repo/Settings";
import * as SourceComments from "#src/repo/SourceComments";
import * as Members from "#src/repo/Members";
import * as Services from "#src/repo/Services";
import * as Templates from "#src/repo/Templates";
import * as TestRepo from "./utils/testRepo.ts";

/**
 * The CLI as `bin.ts` runs it, over a Repo held in memory: when it prompts,
 * refuses, changes files or installs, what reaches stdout and stderr, and the
 * exit code. Where only a disk shows it, such as git or a symlink, the Repo is
 * on the real disk, and where only the tools do, rk runs on pnpm and vp. The
 * Repo is the real one, so a command that asks it for the wrong thing changes
 * the wrong files. Its compiler is `fakeCompiler`, below.
 * stdin is not a terminal unless a test says so, as under an agent or the task
 * runner.
 */

/** Every error class `RepoError` exports, by name, as an instance. */
type Errors = {
  [
    Name in keyof typeof RepoError as (typeof RepoError)[Name] extends abstract new (
      ...args: never
    ) => Error
      ? Name
      : never
  ]: (typeof RepoError)[Name] extends abstract new (...args: never) => infer E ? E : never;
};
/**
 * An error Effect prints as one meant for people. It declares `userMessage`
 * optional on every `Error`, so having the key isn't enough: it must always be
 * a string.
 */
type Printed = { readonly [Key in CliError.userMessage]: string };
/** The errors that don't set `userMessage`. */
type Unprinted = {
  [Name in keyof Errors]: Errors[Name] extends Printed ? never : Name;
}[keyof Errors];

/**
 * Type-level: every error `RepoError` exports gives a `userMessage`, so Effect
 * prints it as one meant for people, which no run of rk can show for each. An
 * error without it fails `vpr check` here, by name. The second line fails if
 * `Errors` ever stops finding the classes.
 */
export const unprinted: [Unprinted] extends [never] ? "none" : Unprinted = "none";
export const found: "HasDependents" extends keyof Errors ? true : false = true;

/** What the Repo's services fail with as they load, and `rk` over them. */
type LoadFailure = Layer.Error<ReturnType<typeof Services.layer>>;
type Failure = Command.Error<ReturnType<typeof Rk.make<LoadFailure, never>>>;
type Unnamed = Exclude<Failure, Printed>;

/**
 * Type-level: whatever a command, or a service that loads with the Repo, fails
 * with gives a `userMessage`. One without it, such as a `PlatformError` that
 * `RepoError.fromPlatformError` was left off, would be printed as a stack trace,
 * and fails `vpr check` here. The second line fails if the services ever stop
 * giving `Rk.make` a `PlatformError` to name.
 */
export const unnamed: [Unnamed] extends [never] ? "none" : { readonly unnamed: Unnamed } = "none";
export const loadFails: PlatformError.PlatformError extends LoadFailure ? true : false = true;

const root = TestRepo.ROOT;

const SETTINGS_FILE = "/repo/.rk/settings.json";

/** The folder of the files repokit copies, on the real disk. */
const TEMPLATES_DIR = fileURLToPath(new URL("../templates", import.meta.url));

/** A router's block holding `entries`, one a line, as its text. */
const block = (...entries: ReadonlyArray<string>) =>
  `${["<!-- router -->", ...entries, "<!-- /router -->"].join("\n")}\n`;

/** The settings file of a Repo that is set up. */
const SET_UP = {
  [SETTINGS_FILE]:
    '{ "privateScope": "@repo", "publicScope": "@acme", "tsCompiler": "tsrs", "effectTsGo": true }\n',
};

/**
 * AI docs at the root on `@repo/foo`, whose own router leads into the
 * package. The root's has no block, which a command that changes it refuses.
 */
const ROOT_AI_DOCS = {
  "/repo/ai-docs/+router.md": "# AI Docs\n\n- [foo/](./foo/+router.md): foo.\n",
  "/repo/ai-docs/foo/+router.md": `# foo\n\n${block("- [src/](../../packages/foo/src/): its source.")}`,
};

/** `@acme/a` depending on `@acme/b`, as `dep add` leaves them. */
const LINKED = {
  ...TestRepo.PACKAGES,
  ...TestRepo.publicPackage("a", {
    json: { dependencies: { "@acme/b": "workspace:*" } },
    references: ["b"],
  }),
};

/** `@acme/a` installing `@acme/b` from npm, which `dep add` and `dep rm` leave to pnpm. */
const FROM_NPM = {
  ...TestRepo.PACKAGES,
  ...TestRepo.publicPackage("a", { json: { dependencies: { "@acme/b": "^1.0.0" } } }),
};

/** What `dep add` and `dep rm` change of `@acme/a`: its manifest, and its build references. */
const dependencyChanges = [
  { _tag: "Update", path: "/repo/packages/a/package.json" },
  { _tag: "Update", path: "/repo/packages/a/tsconfig.build.json" },
];

/** A Repo in memory, with the Draft its commands commit, and the disk under both. */
interface InMemory {
  readonly services: Context.Context<Services.Services>;
  readonly draft: Draft.Service;
  readonly disk: FileSystem.FileSystem;
}

/**
 * `packages/<folder>` with each of `examples` in a doc comment of its
 * `src/index.ts`, and the `tsconfig.json` they are checked with. The first line
 * of the first example is line 3.
 */
const examplesIn = (folder: string, ...examples: ReadonlyArray<string>) => ({
  [`${root}/packages/${folder}/tsconfig.json`]: "{}",
  [`${root}/packages/${folder}/src/index.ts`]: [
    "/**",
    ...examples
      .flatMap((code) => ["```ts", ...code.split("\n"), "```"])
      .map((line) => ` * ${line}`),
    " */",
    "export {};",
    "",
  ].join("\n"),
});

/** An example with the one error `fakeCompiler` knows, at its column 7. */
const WRONG_EXAMPLE = "const greeting: string = 1";

/** `TestRepo.PACKAGES`, with one example, in `@acme/a`. */
const ONE_EXAMPLE = { ...TestRepo.PACKAGES, ...examplesIn("a", "1;") };

/** The build of `packages/<folder>`, as declaration files of each of `names`. */
const buildOf = (folder: string, ...names: ReadonlyArray<string>) =>
  Object.fromEntries(
    names.map((name) => [`${root}/packages/${folder}/dist/${name}.d.ts`, "export {};\n"]),
  );

/**
 * `@acme/a` and `@acme/b`, built, with nothing for any check to find: 2
 * declaration files and 3 examples in one, and 1 of each in the other.
 */
const BUILT = {
  ...TestRepo.EMPTY,
  [`${root}/.gitignore`]: "dist/\n",
  ...TestRepo.publicPackage("a"),
  ...buildOf("a", "index", "Greeter"),
  ...examplesIn("a", "1;", "2;", "3;"),
  ...TestRepo.publicPackage("b"),
  ...buildOf("b", "index"),
  ...examplesIn("b", "1;"),
};

/**
 * A Repo of `files` that records what its commands committed: each commit that
 * wrote or ran something. It is set up, unless a test says otherwise or gives
 * its settings file among `files`.
 */
const inMemory = Effect.fnUntraced(function* (
  options: Partial<Omit<TestRepo.Options, "root">> & {
    /** Whether it has a settings file when `files` holds none. */
    readonly setUp?: boolean;
  } = {},
) {
  const { files = TestRepo.PACKAGES, setUp = true, ...answers } = options;
  const commits = yield* Ref.make<ReadonlyArray<Draft.Committed>>([]);
  // Built in the test's scope, since every run in the test is of the same Repo. Its
  // paths are POSIX ones on any platform, as those of its files are.
  const built = yield* TestRepo.layer({
    ...answers,
    files: { ...(setUp ? SET_UP : {}), ...files },
  }).pipe(Layer.provide(Path.layer), Layer.build);
  const held = Context.get(built, Draft.Draft);
  const draft = Draft.Draft.of({
    ...held,
    commit: Effect.tap(held.commit, (committed) =>
      committed.dryRun || committed.changes.length === 0
        ? Effect.void
        : Ref.update(commits, (all) => [...all, committed]),
    ),
  });
  const toolchain = Context.get(built, TestToolchain.TestToolchain);
  return {
    commits: Ref.get(commits),
    /** Every tool, install and format the runs ran, in order. */
    ran: toolchain.ran,
    /** Makes the next listing, install, format or tool of the runs fail. */
    failNext: toolchain.failNext,
    /** Makes the runs' next use of a file fail, as a disk that refuses it does. */
    failNextOnDisk: Context.get(built, TestFileSystem.TestFileSystem).failNext,
    /** How many times the runs listed the Repo's packages. */
    timesListed: toolchain.timesListed,
    exists: draft.exists,
    /** What is in the settings file. */
    settings: draft.readFileString(SETTINGS_FILE),
    /** A package's `package.json` as the run left it, by its directory from the root; the root's is "". */
    manifest: (dir: string) =>
      Effect.map(
        draft.readFileString([root, dir, "package.json"].filter((part) => part !== "").join("/")),
        (text) => JSON.parse(text),
      ),
    repo: {
      // Only what `rk`'s layer gives: `built` has a Draft too, which would replace the one that records commits.
      services: Context.pick(
        Members.Members,
        Templates.Templates,
        Git.Git,
        PackageManager.PackageManager,
        Formatter.Formatter,
        SourceComments.SourceComments,
      )(built),
      draft,
      disk: Context.get(built, FileSystem.FileSystem),
    } satisfies InMemory,
  };
});

/** `inMemory` with `text` in the settings file. */
const withSettings = (text: string, options: Parameters<typeof inMemory>[0] = {}) => {
  const { files = TestRepo.PACKAGES } = options;
  return inMemory({ ...options, files: { ...files, [SETTINGS_FILE]: text } });
};

/** A Repo of `files`, whose compiler is the fake one. */
const compiled = (files: Readonly<Record<string, string>>) =>
  inMemory({ files, exec: fakeCompiler });

/** What a run sees of the machine: the repo root as its directory, unless a test says otherwise. */
interface Machine extends Omit<TestCli.Options, "args"> {
  /** What happens elsewhere while a prompt waits, before any key. */
  readonly whileAsked?: Effect.Effect<void>;
}

const ENTER = TestTerminal.inputKey("enter");
const DOWN = TestTerminal.inputKey("down");

/** The answer a prompt starts at cleared, `text` typed in its place, then Enter. */
const answer = (text: string) =>
  Effect.andThen(TestTerminal.inputKey("u", { ctrl: true }), TestTerminal.inputText(`${text}\n`));

/** Runs `program` with `whileAsked` happening each time it starts to read keys. */
const interrupting =
  (whileAsked: Effect.Effect<void>) =>
  <A, E, R>(program: Effect.Effect<A, E, R>) =>
    Effect.flatMap(Terminal.Terminal, (terminal) =>
      Effect.provideService(
        program,
        Terminal.Terminal,
        Terminal.make({ ...terminal, readInput: Effect.andThen(whileAsked, terminal.readInput) }),
      ),
    );

/**
 * Run the CLI on `args` over the Repo of `layer`, started as `bin.ts` starts it,
 * with its Draft and on the disk of the Effect it is in.
 *
 * A defect fails the test: it is a mistake in `rk`, or a tool or a file the test
 * didn't describe, and a run that meets one exits 1 with nothing on stderr, as
 * if there were nothing to say.
 */
const runIn = <
  E,
  RIn extends FileSystem.FileSystem | Path.Path | CliKit.Root | Stdio.Stdio = never,
>(
  repo: { readonly layer: Layer.Layer<Services.Services, E, RIn>; readonly draft: Draft.Service },
  args: ReadonlyArray<string>,
  { whileAsked = Effect.void, ...machine }: Machine = {},
) => {
  const cli = Rk.make(repo.layer).pipe(
    Command.provide(Layer.succeed(Draft.Draft, repo.draft)),
    CliKit.withRunMode,
  );
  const program = Command.run(cli, { version: "0.0.0" }).pipe(
    Effect.provide(CliKit.layer({ rootMarker: Settings.FILE })),
    interrupting(whileAsked),
  );
  return TestCli.run(program, { cwd: root, ...machine, args }).pipe(
    Effect.tap(({ exit }) =>
      Exit.isFailure(exit) && Cause.hasDies(exit.cause)
        ? exit.cause.pipe(
            Cause.squash,
            Cause.die,
            Cause.annotate(Cause.annotations(exit.cause)),
            Effect.failCause,
          )
        : Effect.void,
    ),
  );
};

/** Runs git in `dir`, as a person would have before `rk`. */
const git = (dir: string, ...args: ReadonlyArray<string>) =>
  ChildProcessSpawner.ChildProcessSpawner.pipe(
    Effect.flatMap((spawner) => spawner.exitCode(ChildProcess.make("git", args, { cwd: dir }))),
  );

/** Makes `dir` a git repository, which every command that asks git for the Repo's files needs. */
const gitInit = (dir: string) => git(dir, "init", "--quiet");

/** Makes the folder `dir` of the git repository at `root` a repository with one commit, as a clone in it is. */
const gitInside = Effect.fnUntraced(function* (root: string, dir: string) {
  const path = yield* Path.Path;
  const inside = path.join(root, dir);
  yield* gitInit(inside);
  yield* git(inside, "add", ".");
  // Named here, since the machine may have no one to commit as.
  yield* git(inside, "-c", "user.name=a", "-c", "user.email=a@b.dev", "commit", "-qm", "first");
});

/** Run the CLI on `args` over the Repo in memory. */
const run = (
  { services, draft, disk }: InMemory,
  args: ReadonlyArray<string>,
  machine: Machine = {},
) =>
  runIn({ layer: Layer.succeedContext(services), draft }, args, machine).pipe(
    Effect.provideService(FileSystem.FileSystem, disk),
  );

/**
 * Real child processes, and nothing else of Node's: with its `Stdio` too, what
 * a tool prints would go to the terminal the tests run in, and not to the run's
 * `stderr`.
 */
const realProcesses = Layer.effect(
  ChildProcessSpawner.ChildProcessSpawner,
  ChildProcessSpawner.ChildProcessSpawner,
).pipe(Layer.provide(NodeServices.layer));

/** The Draft on the disk a test runs on, there until the test ends. */
const draftOnDisk = Effect.map(Layer.build(Draft.layerFileSystem), Context.get(Draft.Draft));

/**
 * A Repo on the real disk, set up, holding `files`, each text by its path from
 * the root: only a disk has symlinks, folders with nothing in them, git, and
 * the files repokit ships. `runOn` runs the CLI there over the Repo a layer gives.
 */
const writtenToDisk = Effect.fnUntraced(function* (files: Readonly<Record<string, string>>) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  // Resolved, as the Repo's root is: on macOS the temp folder is behind a symlink.
  const dir = yield* fs.realPath(yield* fs.makeTempDirectoryScoped({ prefix: "rk-commands-" }));
  const at = (file: string) => path.join(dir, file);
  const all = {
    "pnpm-workspace.yaml": "packages:\n  - packages/*\n",
    "package.json": "{}",
    ".rk/settings.json": SET_UP[SETTINGS_FILE],
    ...files,
  };
  for (const [file, text] of Object.entries(all)) {
    yield* fs.makeDirectory(path.dirname(at(file)), { recursive: true });
    yield* fs.writeFileString(at(file), text);
  }
  const draft = yield* draftOnDisk;
  return {
    dir,
    at,
    fs,
    /** Run the CLI on `args` in it, over the Repo of `layer`. */
    runOn:
      <E, RIn extends FileSystem.FileSystem | Path.Path | CliKit.Root | Stdio.Stdio>(
        layer: Layer.Layer<Services.Services, E, RIn>,
      ) =>
      (args: ReadonlyArray<string>, machine: Machine = {}) =>
        runIn({ layer, draft }, args, { cwd: dir, ...machine }),
    read: (file: string) => fs.readFileString(at(file)),
    /** Every file, folder and symlink in `folder`, from it, sorted. */
    left: (folder: string) =>
      Effect.map(fs.readDirectory(at(folder), { recursive: true }), (names) => names.toSorted()),
  };
});

/**
 * A Repo on the real disk holding `files`, on a Toolchain that lists each
 * folder given a `package.json` as a package, and runs nothing.
 */
const repoOnRealDisk = Effect.fnUntraced(function* (files: Readonly<Record<string, string>>) {
  const path = yield* Path.Path;
  const { runOn, ...disk } = yield* writtenToDisk(files);
  const packages = TestRepo.packagesIn(path, Object.keys(files));
  const repoLayer = Services.layerOnToolchain({ templatesDir: TEMPLATES_DIR }).pipe(
    Layer.provideMerge(
      Layer.mergeAll(TestToolchain.layer({ packages }), Git.layer, SourceComments.layer),
    ),
    Layer.provide(Layer.succeed(CliKit.Root, disk.dir)),
    Layer.provide(realProcesses),
  );
  return { ...disk, run: runOn(repoLayer) };
});

/** A `package.json` of `json`, in `dir` from the root. */
const manifestIn = (dir: string, json: object) => ({
  [`${root}/${dir}/package.json`]: JSON.stringify(json),
});

/** What a package that can be a dependency exports. */
const EXPORTS = { ".": "./src/index.ts" };

const FOO_MANIFEST = `${root}/packages/foo/package.json`;

/** `@repo/foo` with one thing for `pkg check --fix` to fix: its tests can't import its modules as `#src/*`. */
const FIXABLE = TestRepo.privatePackage("foo", { exports: EXPORTS });

/** `FIXABLE`, with a `publishConfig` too, which a private package has no use for: a person decides what to do. */
const PARTLY_FIXABLE = TestRepo.privatePackage("foo", {
  exports: EXPORTS,
  publishConfig: { access: "public" },
});

/** What `--fix` adds to either. */
const FIXED = { imports: { "#src/*": "./src/*.ts" } };

/** What a dry run says it would do: its lines below the heading, which is CliKit's. */
const wouldDo = (stdout: string) => stdout.split("\n").slice(1);

/**
 * The first line of each Finding in a check's errors: its location in brackets,
 * then the problem. Under doctor, the name of the check that found it comes first.
 */
const problemsIn = (stderr: string) =>
  stderr.split("\n").filter((line) => /^ {2}(?:\(\S+\) +)?\[[^\]]+\]: /.test(line));

/** A settings file laid out by hand, with a comment and a key `rk` doesn't know. */
const handWritten = (publicScope: string) =>
  `{\n\t// ours\n\t"publicScope": "${publicScope}",\n\t"privateScope": "@repo",\n\t"tsCompiler": "tsrs", "effectTsGo": true,\n\t"later": [1]\n}\n`;

/** A Repo with `docs` in `ai-docs/`, and `others` anywhere, each by its path from there. */
const withDocs = (
  docs: Readonly<Record<string, string>>,
  options: {
    readonly others?: Readonly<Record<string, string>>;
  } = {},
) => {
  const under = (dir: string, files: Readonly<Record<string, string>>) =>
    Object.fromEntries(Object.entries(files).map(([file, text]) => [`${dir}/${file}`, text]));
  const { others = {} } = options;
  const files = {
    ...TestRepo.EMPTY,
    ...under(`${root}/ai-docs`, docs),
    ...under(root, others),
  };
  return Effect.map(inMemory({ files }), ({ repo }) => repo);
};
/** Run the check `args` name, and give each Finding's first line: its location and problem. */
const findingsOf = Effect.fnUntraced(function* (repo: InMemory, args: ReadonlyArray<string>) {
  const { code, stderr } = yield* run(repo, args);
  const found = stderr.split("\n").filter((line) => line.startsWith("  ["));
  expect(code).toBe(found.length === 0 ? 0 : 1);
  return found.map((line) => line.trim());
});

layer(NodeServices.layer)((it) => {
  describe("init", () => {
    /** For `inMemory`: the Repo's packages use `@found` privately and `@published` publicly. */
    const suggesting = {
      files: {
        ...TestRepo.EMPTY,
        ...TestRepo.privatePackage("a", { name: "@found/a" }),
        ...TestRepo.publicPackage("b", { json: { name: "@published/b" } }),
      },
    };
    const flags = ["--private-scope", "@repo", "--public-scope", "@acme"];
    const created = `{
  "$schema": "../node_modules/@camocado/repokit/settings.schema.json",
  "privateScope": "@repo",
  "publicScope": "@acme",
  "tsCompiler": "tsrs",
  "effectTsGo": true
}
`;

    it.effect(
      "with every flag and no terminal, writes the settings file and says what is set",
      () =>
        Effect.gen(function* () {
          const { repo, settings } = yield* inMemory({ setUp: false });
          const outcome = yield* run(repo, ["init", ...flags]);
          expect(outcome.code).toBe(0);
          expect(yield* settings).toBe(created);
          expect(outcome.stdout.split("\n")).toEqual([
            "[created] .rk/settings.json",
            "    privateScope @repo",
            "    publicScope  @acme",
            "    tsCompiler   tsrs",
            "    effectTsGo   true",
          ]);
        }),
    );

    /** The root's `package.json`, listing each of `names` as a devDependency. */
    const rootListing = (names: ReadonlyArray<string>, json: object = {}) => ({
      [`${root}/package.json`]: JSON.stringify({
        name: "monorepo",
        private: true,
        devDependencies: Object.fromEntries(names.map((name) => [name, "1.0.0"])),
        ...json,
      }),
    });

    it.effect.each([
      { lists: ["tsrs", "@effect/tsgo"], tsCompiler: "tsrs", effectTsGo: true },
      { lists: ["typescript", "tsrs"], tsCompiler: "tsrs", effectTsGo: false },
      { lists: ["typescript"], tsCompiler: "tsc", effectTsGo: false },
      { lists: ["typescript", "@effect/tsgo"], tsCompiler: "tsc", effectTsGo: true },
    ])(
      "in a root listing $lists, sets tsCompiler $tsCompiler and effectTsGo $effectTsGo, asking neither",
      ({ lists, tsCompiler, effectTsGo }) =>
        Effect.gen(function* () {
          const { repo, settings } = yield* inMemory({
            files: { ...TestRepo.PACKAGES, ...rootListing(lists) },
            setUp: false,
          });
          // With no terminal, a question would fail naming a flag.
          expect((yield* run(repo, ["init", ...flags])).code).toBe(0);
          expect(JSON.parse(yield* settings)).toMatchObject({ tsCompiler, effectTsGo });
        }),
    );

    it.effect("reads the root's compiler past a null dependencies, which is none", () =>
      Effect.gen(function* () {
        const { repo, settings } = yield* inMemory({
          files: { ...TestRepo.PACKAGES, ...rootListing(["tsrs"], { dependencies: null }) },
          setUp: false,
        });
        expect((yield* run(repo, ["init", ...flags])).code).toBe(0);
        expect(JSON.parse(yield* settings)).toMatchObject({ tsCompiler: "tsrs" });
      }),
    );

    it.effect(
      "in a root listing neither compiler, fails naming tsc and tsrs before any question",
      () =>
        Effect.gen(function* () {
          const { exists, repo } = yield* inMemory({
            files: { ...TestRepo.PACKAGES, ...rootListing(["@effect/tsgo"]) },
            setUp: false,
          });
          // A question would meet an ended input and interrupt the run (130).
          const outcome = yield* run(repo, ["init"], { terminal: Effect.void });
          expect(outcome.code).toBe(1);
          expect(outcome.stderr).toContain(
            "The root package.json lists neither tsrs nor typescript, so init can't tell whether the Repo compiles with tsrs or tsc for \"tsCompiler\" in .rk/settings.json: add the one it builds with to the root's devDependencies, such as with vp add -D tsrs, and run init again",
          );
          expect(yield* exists(SETTINGS_FILE)).toBe(false);
        }),
    );

    it.effect("keeps tsCompiler and effectTsGo once set, whatever the root lists", () =>
      Effect.gen(function* () {
        const set = SET_UP[SETTINGS_FILE].replace(
          '"tsCompiler": "tsrs", "effectTsGo": true',
          '"tsCompiler": "tsc", "effectTsGo": false',
        );
        const { repo, settings } = yield* withSettings(set, {
          files: { ...TestRepo.PACKAGES, ...rootListing([]) },
        });
        expect((yield* run(repo, ["init"])).code).toBe(0);
        expect(yield* settings).toBe(set);
        // One set and one not: only the missing one comes from the root.
        const half = SET_UP[SETTINGS_FILE].replace(
          '"tsCompiler": "tsrs", "effectTsGo": true',
          '"tsCompiler": "tsc"',
        );
        const listing = yield* withSettings(half, {
          files: { ...TestRepo.PACKAGES, ...rootListing(["tsrs", "@effect/tsgo"]) },
        });
        expect((yield* run(listing.repo, ["init"])).code).toBe(0);
        expect(JSON.parse(yield* listing.settings)).toMatchObject({
          tsCompiler: "tsc",
          effectTsGo: true,
        });
      }),
    );

    /** `init` with `scope` as the private scope, and `acme` as the public one. */
    const initWith = (scope: string) => [
      "init",
      "--private-scope",
      scope,
      "--public-scope",
      "acme",
    ];

    it.effect.each([
      { given: "repo", what: "adds the @ a scope was given without" },
      { given: " @repo ", what: "trims a scope" },
    ])("$what", ({ given }) =>
      Effect.gen(function* () {
        const { repo, settings } = yield* inMemory({ setUp: false });
        expect((yield* run(repo, initWith(given))).code).toBe(0);
        expect(yield* settings).toBe(created);
      }),
    );

    it.effect("refuses a malformed scope, and writes nothing", () =>
      Effect.gen(function* () {
        const { exists, repo } = yield* inMemory({ setUp: false });
        const outcome = yield* run(repo, initWith("Bad Scope"));
        expect(outcome.code).toBe(1);
        expect(outcome.stderr).toContain("Bad Scope is not a valid scope");
        expect(yield* exists(SETTINGS_FILE)).toBe(false);
      }),
    );

    it.effect("at a terminal, suggests the scopes in use: Enter takes each", () =>
      Effect.gen(function* () {
        const { repo, settings } = yield* inMemory({ ...suggesting, setUp: false });
        expect(
          (yield* run(repo, ["init"], { terminal: TestTerminal.inputText("\n\n") })).code,
        ).toBe(0);
        expect(JSON.parse(yield* settings)).toMatchObject({
          privateScope: "@found",
          publicScope: "@published",
        });
      }),
    );

    describe("at a terminal, the scopes it suggests", () => {
      /** The settings `init` writes over a Repo of `files`, answered by `keys`. */
      const settingsAnswering = Effect.fnUntraced(function* (
        files: Readonly<Record<string, string>>,
        keys: NonNullable<Machine["terminal"]>,
      ) {
        const { repo, settings } = yield* inMemory({
          files: { ...TestRepo.EMPTY, ...files },
          setUp: false,
        });
        expect((yield* run(repo, ["init"], { terminal: keys })).code).toBe(0);
        return JSON.parse(yield* settings);
      });

      it.effect("are those most packages of each visibility are named in, wherever they are", () =>
        Effect.gen(function* () {
          const settings = yield* settingsAnswering(
            {
              [`${root}/package.json`]: JSON.stringify({
                name: "@root/monorepo",
                private: true,
                devDependencies: { "@effect/tsgo": "1.0.0", tsrs: "1.0.0" },
              }),
              ...TestRepo.privatePackage("a", { name: "@internal/a" }),
              ...manifestIn("lib/b", { name: "@internal/b", private: true }),
              ...manifestIn("lib/c", { name: "@elsewhere/c", private: true }),
              ...manifestIn("lib/d", { name: "unscoped", private: true }),
              ...manifestIn("lib/e", { name: "@acme/e" }),
            },
            TestTerminal.inputText("\n\n"),
          );
          expect(settings).toMatchObject({ privateScope: "@internal", publicScope: "@acme" });
        }),
      );

      describe("beside apps", () => {
        const apps = {
          ...manifestIn("apps/one", { name: "@apps/one", private: true }),
          ...manifestIn("apps/two", { name: "@apps/two", private: true }),
        };
        const keys = Effect.all([ENTER, answer("@acme")]);

        it.effect("are those of the packages under packages/, whatever the apps have", () =>
          Effect.gen(function* () {
            const settings = yield* settingsAnswering(
              { ...apps, ...TestRepo.privatePackage("a") },
              keys,
            );
            expect(settings.privateScope).toBe("@repo");
          }),
        );

        it.effect("are an app's when no package under packages/ has one", () =>
          Effect.gen(function* () {
            expect((yield* settingsAnswering(apps, keys)).privateScope).toBe("@apps");
          }),
        );
      });

      it.effect("are the first by name of those used equally", () =>
        Effect.gen(function* () {
          const settings = yield* settingsAnswering(
            {
              ...TestRepo.privatePackage("a", { name: "@zed/a" }),
              ...TestRepo.privatePackage("b", { name: "@acme/b" }),
            },
            Effect.all([ENTER, answer("@pub")]),
          );
          expect(settings.privateScope).toBe("@acme");
        }),
      );

      it.effect(
        "are none for a visibility no package is named in a scope of, so Enter takes nothing",
        () =>
          Effect.gen(function* () {
            const settings = yield* settingsAnswering(
              {
                ...TestRepo.privatePackage("a"),
                ...manifestIn("packages/c", { name: "unscoped" }),
              },
              Effect.all([ENTER, ENTER, answer("@pub")]),
            );
            expect(settings.publicScope).toBe("@pub");
          }),
      );
    });

    it.effect("at a terminal, takes a typed answer, asking again for a malformed one", () =>
      Effect.gen(function* () {
        const { repo, settings } = yield* inMemory({ ...suggesting, setUp: false });
        const keys = Effect.all([answer("No Spaces"), answer("@repo"), answer("acme")]);
        expect((yield* run(repo, ["init"], { terminal: keys })).code).toBe(0);
        expect(yield* settings).toBe(created);
      }),
    );

    it.effect(
      "again at a terminal, starts at the current answers: Enter alone changes nothing",
      () =>
        Effect.gen(function* () {
          const { repo, settings } = yield* inMemory(suggesting);
          const outcome = yield* run(repo, ["init"], {
            terminal: TestTerminal.inputText("\n\n"),
          });
          expect(outcome.code).toBe(0);
          expect(yield* settings).toBe(SET_UP[SETTINGS_FILE]);
          expect(outcome.stdout).toContain("[unchanged]");
        }),
    );

    it.effect("again with a flag, changes only its setting, and keeps the rest of the file", () =>
      Effect.gen(function* () {
        const { repo, settings } = yield* withSettings(handWritten("@acme"), suggesting);
        const outcome = yield* run(repo, ["init", "--public-scope", "@other"]);
        expect(outcome.code).toBe(0);
        expect(yield* settings).toBe(handWritten("@other"));
        expect(outcome.stdout).toContain("[updated]");
      }),
    );

    it.effect("without a terminal, a setting neither given nor set fails naming its flag", () =>
      Effect.gen(function* () {
        // A scope in use is only ever suggested: nobody confirmed it here.
        const { exists, repo } = yield* inMemory({ ...suggesting, setUp: false });
        const first = yield* run(repo, ["init"]);
        expect(first.code).toBe(1);
        expect(first.stderr).toContain(
          "so pass --private-scope\n  rk init --private-scope <scope> --public-scope <scope>",
        );
        const second = yield* run(repo, ["init", "--private-scope", "@repo"]);
        expect(second.code).toBe(1);
        expect(second.stderr).toContain(
          "so pass --public-scope\n  rk init --private-scope @repo --public-scope <scope>",
        );
        expect(yield* exists(SETTINGS_FILE)).toBe(false);
      }),
    );

    it.effect("when the packages can't be listed, only goes without a suggestion", () =>
      Effect.gen(function* () {
        const { failNext, repo, settings } = yield* inMemory({ ...suggesting, setUp: false });
        const error = CliKitError.ProcessExited.make({ command: "vp pm ls", exitCode: 1 });
        // The Repo lists its packages once, so this is the answer to every question.
        yield* failNext(TestToolchain.Failure.Packages({ error }));
        const outcome = yield* run(repo, ["init"]);
        expect(outcome.code).toBe(1);
        expect(outcome.stderr).toContain("so pass --private-scope");
        const keys = Effect.all([ENTER, answer("@repo"), ENTER, answer("@acme")]);
        expect((yield* run(repo, ["init"], { terminal: keys })).code).toBe(0);
        // Enter took neither scope in use, since neither was suggested.
        expect(yield* settings).toBe(created);
      }),
    );

    it.effect("in a file missing one setting, needs only that one given", () =>
      Effect.gen(function* () {
        const { repo, settings } = yield* withSettings(
          '{ "privateScope": "@repo", "tsCompiler": "tsc", "effectTsGo": false }\n',
        );
        const outcome = yield* run(repo, ["init"]);
        expect(outcome.code).toBe(1);
        expect(outcome.stderr).toContain("so pass --public-scope");
        expect((yield* run(repo, ["init", "--public-scope", "@acme"])).code).toBe(0);
        expect(JSON.parse(yield* settings)).toEqual({
          privateScope: "@repo",
          publicScope: "@acme",
          tsCompiler: "tsc",
          effectTsGo: false,
        });
      }),
    );

    it.effect("--dry-run --json gives the settings as a Result, and writes nothing", () =>
      Effect.gen(function* () {
        const { exists, repo } = yield* inMemory({ setUp: false });
        const outcome = yield* run(repo, ["init", ...flags, "--dry-run", "--json"]);
        expect(outcome.code).toBe(0);
        expect(JSON.parse(outcome.stdout)).toEqual({
          dryRun: true,
          changes: [{ _tag: "Create", path: SETTINGS_FILE }],
          runs: [],
          userRuns: [],
          path: SETTINGS_FILE,
          settings: {
            privateScope: "@repo",
            publicScope: "@acme",
            tsCompiler: "tsrs",
            effectTsGo: true,
          },
        });
        expect(yield* exists(SETTINGS_FILE)).toBe(false);
      }),
    );

    it.effect("--dry-run shows what it would write, and writes nothing", () =>
      Effect.gen(function* () {
        const { exists, repo } = yield* inMemory({ setUp: false });
        const outcome = yield* run(repo, ["init", ...flags, "--dry-run"]);
        expect(outcome.code).toBe(0);
        expect(wouldDo(outcome.stdout)[0]).toBe("  create .rk/settings.json");
        expect(outcome.stdout).toContain("privateScope @repo");
        expect(yield* exists(SETTINGS_FILE)).toBe(false);
      }),
    );
  });

  describe("config", () => {
    it.effect("with a flag, changes only its setting, and keeps the rest of the file", () =>
      Effect.gen(function* () {
        const { repo, settings } = yield* withSettings(handWritten("@acme"));
        const outcome = yield* run(repo, ["config", "--public-scope", "@other"]);
        expect(outcome.code).toBe(0);
        expect(yield* settings).toBe(handWritten("@other"));
        expect(outcome.stdout.split("\n")).toEqual([
          "[updated] .rk/settings.json",
          "    privateScope @repo",
          "    publicScope  @other",
          "    tsCompiler   tsrs",
          "    effectTsGo   true",
        ]);
      }),
    );

    it.effect("with every flag, changes every setting", () =>
      Effect.gen(function* () {
        const { repo, settings } = yield* withSettings(handWritten("@acme"));
        const flags = [
          ...["--private-scope", "mine", "--public-scope", "@other"],
          ...["--ts-compiler", "tsc", "--no-effect-tsgo"],
        ];
        expect((yield* run(repo, ["config", ...flags])).code).toBe(0);
        expect(yield* settings).toBe(
          handWritten("@other")
            .replace("@repo", "@mine")
            .replace('"tsCompiler": "tsrs"', '"tsCompiler": "tsc"')
            .replace('"effectTsGo": true', '"effectTsGo": false'),
        );
      }),
    );

    it.effect("with no flag, prints every setting and changes nothing, asking nobody", () =>
      Effect.gen(function* () {
        const { repo, settings } = yield* withSettings(handWritten("@acme"));
        // A question would meet an ended input and interrupt the run (130).
        const machine = { terminal: Effect.void };
        const outcome = yield* run(repo, ["config"], machine);
        expect(outcome.code).toBe(0);
        expect(yield* settings).toBe(handWritten("@acme"));
        expect(outcome.stdout.split("\n")).toEqual([
          "[unchanged] .rk/settings.json",
          "    privateScope @repo",
          "    publicScope  @acme",
          "    tsCompiler   tsrs",
          "    effectTsGo   true",
        ]);
      }),
    );

    it.effect("a malformed scope fails as in init, and writes nothing", () =>
      Effect.gen(function* () {
        const { repo, settings } = yield* withSettings(handWritten("@acme"));
        const flags = ["--private-scope", "@mine", "--public-scope", "Bad Scope"];
        const outcome = yield* run(repo, ["config", ...flags]);
        expect(outcome.code).toBe(1);
        expect(outcome.stderr).toContain("is not a valid scope");
        expect(outcome.stdout).toBe("");
        expect(yield* settings).toBe(handWritten("@acme"));
      }),
    );

    it.effect("--ts-compiler tsrs --effect-tsgo sets both compiler settings back", () =>
      Effect.gen(function* () {
        const { repo, settings } = yield* withSettings(
          SET_UP[SETTINGS_FILE].replace(
            '"tsCompiler": "tsrs", "effectTsGo": true',
            '"tsCompiler": "tsc", "effectTsGo": false',
          ),
        );
        const flags = ["--ts-compiler", "tsrs", "--effect-tsgo"];
        expect((yield* run(repo, ["config", ...flags])).code).toBe(0);
        expect(JSON.parse(yield* settings)).toMatchObject({ tsCompiler: "tsrs", effectTsGo: true });
      }),
    );

    it.effect("a compiler other than tsc or tsrs fails, and writes nothing", () =>
      Effect.gen(function* () {
        const { repo, settings } = yield* withSettings(handWritten("@acme"));
        const outcome = yield* run(repo, ["config", "--ts-compiler", "tsgo"]);
        expect(outcome.code).toBe(1);
        expect(outcome.stderr).toContain("tsgo");
        expect(yield* settings).toBe(handWritten("@acme"));
      }),
    );

    it.effect("sets a setting that is missing in the file", () =>
      Effect.gen(function* () {
        const { repo, settings } = yield* withSettings(
          '{ "privateScope": "@repo", "tsCompiler": "tsc", "effectTsGo": false }',
        );
        expect((yield* run(repo, ["config", "--public-scope", "@acme"])).code).toBe(0);
        expect(JSON.parse(yield* settings)).toEqual({
          privateScope: "@repo",
          publicScope: "@acme",
          tsCompiler: "tsc",
          effectTsGo: false,
        });
      }),
    );

    it.effect("fails naming a setting malformed in the file, even given its flag", () =>
      Effect.gen(function* () {
        const contents = '{ "privateScope": "@repo", "publicScope": 3 }';
        const { repo, settings } = yield* withSettings(contents);
        const outcome = yield* run(repo, ["config", "--public-scope", "@acme"]);
        expect(outcome.code).toBe(1);
        expect(outcome.stderr).toContain('["publicScope"]');
        expect(yield* settings).toBe(contents);
      }),
    );

    it.effect("fails naming a setting the flags leave missing, and writes nothing", () =>
      Effect.gen(function* () {
        const contents = '{ "privateScope": "@repo" }';
        const { repo, settings } = yield* withSettings(contents);
        const outcome = yield* run(repo, ["config", "--private-scope", "@mine"]);
        expect(outcome.code).toBe(1);
        expect(outcome.stderr).toContain('["publicScope"]');
        expect(yield* settings).toBe(contents);
      }),
    );

    it.effect("--dry-run shows what it would write, and writes nothing", () =>
      Effect.gen(function* () {
        const { repo, settings } = yield* withSettings(handWritten("@acme"));
        const args = ["config", "--public-scope", "@other", "--dry-run"];
        const outcome = yield* run(repo, args);
        expect(outcome.code).toBe(0);
        expect(wouldDo(outcome.stdout)[0]).toBe("  update .rk/settings.json");
        expect(outcome.stdout).toContain("publicScope  @other");
        expect(yield* settings).toBe(handWritten("@acme"));
      }),
    );

    it.effect.each([
      { args: [], changes: [], publicScope: "@acme" },
      {
        args: ["--public-scope", "@other"],
        changes: [{ _tag: "Update", path: SETTINGS_FILE }],
        publicScope: "@other",
      },
    ])("--json with $args gives the settings as a Result", ({ args, changes, publicScope }) =>
      Effect.gen(function* () {
        const { repo } = yield* withSettings(handWritten("@acme"));
        const outcome = yield* run(repo, ["config", ...args, "--json"]);
        expect(outcome.code).toBe(0);
        expect(JSON.parse(outcome.stdout)).toEqual({
          dryRun: false,
          changes,
          runs: [],
          userRuns: [],
          path: SETTINGS_FILE,
          settings: {
            privateScope: "@repo",
            publicScope,
            tsCompiler: "tsrs",
            effectTsGo: true,
          },
        });
      }),
    );
  });

  describe("a Repo's settings file", () => {
    const commands = [
      ["config", "--public-scope", "@acme"],
      ["pkg"],
      ["pkg", "check"],
      ["pkg", "add", "@repo/widget", "--kind", "library", "--visibility", "private"],
      ["pkg", "make-public", "@repo/foo"],
      ["pkg", "rm", "@repo/foo", "--auto-confirm"],
      ["dep", "add", "@acme/a", "@acme/b"],
      ["dep", "rm", "@acme/a", "@acme/b", "--auto-confirm"],
      ["jsdoc", "check"],
      ["dts", "check"],
      ["ai-doc", "check"],
      ["md", "check"],
      ["ai-doc", "clean", "--tmp"],
      ["doctor"],
    ];
    it.effect.each(commands.map((args) => ({ args })))(
      "missing, fails `$args` naming rk init, and creates no settings file",
      ({ args }) =>
        Effect.gen(function* () {
          const { exists, repo } = yield* inMemory({ setUp: false });
          const outcome = yield* run(repo, args);
          expect(outcome.code).toBe(1);
          expect(outcome.stdout).toBe("");
          // The whole message is checked under "finding the Repo", run in a real folder.
          expect(outcome.stderr).toContain("Run rk init in the repo's root");
          expect(yield* exists(SETTINGS_FILE)).toBe(false);
        }),
    );

    it.effect.each(commands.map((args) => ({ args })))(
      "missing, leaves `$args --help` working",
      ({ args }) =>
        Effect.gen(function* () {
          const { repo } = yield* inMemory({ setUp: false });
          const outcome = yield* run(repo, [...args, "--help"]);
          expect(outcome.code).toBe(0);
          expect(outcome.stdout).toContain("USAGE");
        }),
    );

    it.effect.each([
      { contents: '{ "privateScope": "@repo" }', names: 'Missing key\n  at ["publicScope"]' },
      {
        contents: '{ "privateScope": "@repo", "publicScope": "Acme" }',
        names: 'a lowercase npm scope such as @your-org\n  at ["publicScope"]',
      },
      {
        contents: '{ "$schema": 3, "privateScope": "@repo", "publicScope": "@acme" }',
        names: 'Expected string\n  at ["$schema"]',
      },
      {
        contents: '{ "privateScope": "@repo", "publicScope": "@acme" }',
        names: 'Missing key\n  at ["tsCompiler"]',
      },
      {
        contents: '{ "privateScope": "@repo", "publicScope": "@acme", "tsCompiler": "tsgo" }',
        names: 'at ["tsCompiler"]',
      },
      {
        contents:
          '{ "privateScope": "@repo", "publicScope": "@acme", "tsCompiler": "tsc", "effectTsGo": "yes" }',
        names: 'at ["effectTsGo"]',
      },
      { contents: "{", names: "isn't valid JSON" },
    ])("holding $contents, fails naming the file and the field", ({ contents, names }) =>
      Effect.gen(function* () {
        const { repo } = yield* withSettings(contents);
        const outcome = yield* run(repo, ["pkg", "check"]);
        expect(outcome.code).toBe(1);
        const error = outcome.stderr.replaceAll(/\n +/g, "\n  ");
        expect(error).toContain(".rk/settings.json");
        expect(error).toContain(names);
      }),
    );

    it.effect("gives a command the settings in it", () =>
      Effect.gen(function* () {
        const { repo } = yield* withSettings(
          '{ "privateScope": "@one", "publicScope": "@two", "tsCompiler": "tsc", "effectTsGo": false }',
        );
        const outcome = yield* run(repo, ["pkg", "check"]);
        expect(outcome.code).toBe(1);
        // The names the packages would have in those scopes.
        expect(outcome.stderr).toContain("@one/foo");
        expect(outcome.stderr).toContain("@two/a");
      }),
    );

    it.effect("malformed, is never overwritten by init", () =>
      Effect.gen(function* () {
        const contents = '{ "privateScope": 3, "publicScope": "@acme" }';
        const { repo, settings } = yield* withSettings(contents);
        const outcome = yield* run(repo, ["init", "--private-scope", "@repo"]);
        expect(outcome.code).toBe(1);
        expect(outcome.stderr).toContain('["privateScope"]');
        expect(yield* settings).toBe(contents);
      }),
    );
  });

  describe("the scopes in the settings file", () => {
    const scopes = SET_UP[SETTINGS_FILE].replace("@repo", "@internal").replace("@acme", "@given");

    it.effect("name a new package by its visibility", () =>
      Effect.gen(function* () {
        for (const [visibility, name] of [
          ["private", "@internal/widget"],
          ["public", "@given/widget"],
        ]) {
          const { manifest, repo } = yield* withSettings(scopes);
          const args = ["pkg", "add", "widget", "--kind", "library", "--visibility", visibility];
          expect((yield* run(repo, args)).code).toBe(0);
          expect((yield* manifest("packages/widget")).name).toBe(name);
        }
      }),
    );

    it.effect("name a package made public into the public one", () =>
      Effect.gen(function* () {
        const { repo } = yield* withSettings(scopes, {
          files: {
            ...TestRepo.PACKAGES,
            ...TestRepo.privatePackage("foo", { name: "@internal/foo" }),
          },
        });
        const outcome = yield* run(repo, ["pkg", "make-public", "@internal/foo"]);
        expect(outcome.code).toBe(0);
        expect(outcome.stdout).toBe("[made public] @internal/foo is now @given/foo");
      }),
    );
  });

  describe("pkg rm", () => {
    const removed = [{ _tag: "Remove", path: "/repo/packages/foo" }];

    it.effect(
      "without --auto-confirm and without a terminal, refuses with the command to run",
      () =>
        Effect.gen(function* () {
          const { commits, repo } = yield* inMemory();
          const outcome = yield* run(repo, ["pkg", "rm", "@repo/foo"]);
          expect(outcome.code).toBe(1);
          expect(outcome.stderr).toContain("rk pkg rm @repo/foo --auto-confirm");
          expect(outcome.stdout).toBe("");
          expect(yield* commits).toEqual([]);
        }),
    );

    it.effect("leaves the root AI docs as they are, a folder of the package's name included", () =>
      Effect.gen(function* () {
        const { commits, repo } = yield* inMemory({
          files: { ...TestRepo.PACKAGES, ...ROOT_AI_DOCS },
        });
        const outcome = yield* run(repo, ["pkg", "rm", "@repo/foo", "--auto-confirm"]);
        expect(outcome.code).toBe(0);
        expect(yield* commits).toMatchObject([{ changes: removed }]);
      }),
    );

    it.effect("the same refusal under --json leaves stdout empty, its message on stderr", () =>
      Effect.gen(function* () {
        const { repo } = yield* inMemory();
        const outcome = yield* run(repo, ["pkg", "rm", "@repo/foo", "--json"]);
        expect(outcome.code).toBe(1);
        expect(outcome.stdout).toBe("");
        expect(outcome.stderr).toContain(
          "ERROR\n  no prompt can be answered here, so pass --auto-confirm\n  rk pkg rm @repo/foo --json --auto-confirm",
        );
      }),
    );

    it.effect("at a terminal, deletes the package once the answer is yes", () =>
      Effect.gen(function* () {
        const { exists, repo } = yield* inMemory();
        const outcome = yield* run(repo, ["pkg", "rm", "@repo/foo"], {
          terminal: TestTerminal.inputText("y"),
        });
        expect(outcome.code).toBe(0);
        expect(yield* exists("/repo/packages/foo")).toBe(false);
        expect(yield* exists("/repo/packages/a")).toBe(true);
      }),
    );

    it.effect.each([
      { key: "n", pressed: TestTerminal.inputText("n") },
      { key: "Enter", pressed: ENTER },
    ])("at a terminal, answered $key, deletes nothing and says so", ({ pressed }) =>
      Effect.gen(function* () {
        const { commits, repo } = yield* inMemory();
        const outcome = yield* run(repo, ["pkg", "rm", "@repo/foo"], { terminal: pressed });
        expect(outcome.code).toBe(0);
        expect(outcome.stdout).toBe("[aborted] nothing deleted");
        // Planned before asking, so the Draft still holds the removal: what counts is no commit.
        expect(yield* commits).toEqual([]);
      }),
    );

    it.effect("--dry-run prints the plan and the tools it would run, and commits nothing", () =>
      Effect.gen(function* () {
        const { exists, repo } = yield* inMemory();
        const outcome = yield* run(repo, ["pkg", "rm", "@repo/foo", "--dry-run"]);
        expect(outcome.code).toBe(0);
        expect(wouldDo(outcome.stdout)).toEqual(["  remove packages/foo", "  run    vp install"]);
        expect(yield* exists("/repo/packages/foo")).toBe(true);
      }),
    );

    it.effect(
      "--dry-run --no-install runs no tools, and gives the real run's instruction on stderr",
      () =>
        Effect.gen(function* () {
          const { repo } = yield* inMemory();
          const outcome = yield* run(repo, ["pkg", "rm", "@repo/foo", "--dry-run", "--no-install"]);
          expect(outcome.code).toBe(0);
          expect(wouldDo(outcome.stdout)).toEqual(["  remove packages/foo"]);
          expect(outcome.stderr).toContain("[next] run vp install");
        }),
    );

    it.effect("--dry-run --json reports the same plan as a result, with absolute paths", () =>
      Effect.gen(function* () {
        const { repo } = yield* inMemory();
        const outcome = yield* run(repo, ["pkg", "rm", "@repo/foo", "--dry-run", "--json"]);
        expect(outcome.code).toBe(0);
        expect(JSON.parse(outcome.stdout)).toEqual({
          _tag: "Removed",
          dryRun: true,
          changes: removed,
          runs: ["vp install"],
          userRuns: [],
          packageName: "@repo/foo",
          packagePath: "/repo/packages/foo",
          wasPublic: false,
          unlinked: false,
        });
      }),
    );

    it.effect("takes a name with spaces around it as the name", () =>
      Effect.gen(function* () {
        const { exists, repo } = yield* inMemory();
        const outcome = yield* run(repo, ["pkg", "rm", " @repo/foo ", "--auto-confirm"]);
        expect(outcome.code).toBe(0);
        expect(yield* exists("/repo/packages/foo")).toBe(false);
      }),
    );

    it.effect("of a name with nothing but spaces, fails, and removes nothing", () =>
      Effect.gen(function* () {
        const { commits, repo } = yield* inMemory();
        const outcome = yield* run(repo, ["pkg", "rm", "   ", "--auto-confirm"]);
        expect(outcome.code).toBe(1);
        expect(yield* commits).toEqual([]);
      }),
    );

    it.effect("--auto-confirm commits the changes, installs, and says what it removed", () =>
      Effect.gen(function* () {
        const { commits, exists, repo } = yield* inMemory();
        const outcome = yield* run(repo, ["pkg", "rm", "@repo/foo", "--auto-confirm"]);
        expect(outcome.code).toBe(0);
        expect(yield* exists("/repo/packages/foo")).toBe(false);
        expect(yield* commits).toMatchObject([
          { changes: removed, runs: ["vp install"], userRuns: [] },
        ]);
        expect(outcome.stdout).toBe("[removed] @repo/foo at packages/foo");
        expect(outcome.stderr).toBe("");
      }),
    );

    it.effect(
      "--no-install --json prints the Result on stdout and what is left to do on stderr",
      () =>
        Effect.gen(function* () {
          const { exists, repo } = yield* inMemory();
          const outcome = yield* run(repo, [
            "pkg",
            "rm",
            "@repo/foo",
            "--auto-confirm",
            "--no-install",
            "--json",
          ]);
          expect(outcome.code).toBe(0);
          expect(yield* exists("/repo/packages/foo")).toBe(false);
          expect(JSON.parse(outcome.stdout)).toMatchObject({
            _tag: "Removed",
            runs: [],
            userRuns: ["vp install"],
          });
          expect(outcome.stderr).toBe("[next] run vp install to relink the repo's packages");
        }),
    );

    it.effect(
      "a public package's removal notes on stderr that npm is untouched, also under --json",
      () =>
        Effect.gen(function* () {
          const { repo } = yield* inMemory();
          const outcome = yield* run(repo, ["pkg", "rm", "@acme/b", "--auto-confirm", "--json"]);
          expect(outcome.code).toBe(0);
          expect(JSON.parse(outcome.stdout)).toMatchObject({ _tag: "Removed", wasPublic: true });
          expect(outcome.stderr).toBe(
            "[note] any release already on npm is untouched; deprecate it there if needed",
          );
        }),
    );

    it.effect("Ctrl-C at the confirmation (input ends) exits 130 and deletes nothing", () =>
      Effect.gen(function* () {
        const { commits, repo } = yield* inMemory();
        const outcome = yield* run(repo, ["pkg", "rm", "@repo/foo"], { terminal: Effect.void });
        expect(outcome.code).toBe(130);
        expect(outcome.stdout).toBe("");
        expect(yield* commits).toEqual([]);
      }),
    );

    it.effect("--no-input never prompts, even at a terminal", () =>
      Effect.gen(function* () {
        const { commits, repo } = yield* inMemory();
        const outcome = yield* run(repo, ["pkg", "rm", "@repo/foo", "--no-input"], {
          terminal: Effect.void,
        });
        expect(outcome.code).toBe(1);
        expect(outcome.stderr).toContain("rk pkg rm @repo/foo --no-input --auto-confirm");
        expect(yield* commits).toEqual([]);
      }),
    );

    /** A Repo whose root lists `name`, the package in `files`. */
    const listedInRoot = (name: string, files: Readonly<Record<string, string>>) =>
      inMemory({
        files: {
          ...TestRepo.PACKAGES,
          ...files,
          "/repo/package.json": JSON.stringify({
            name: "monorepo",
            private: true,
            devDependencies: { [name]: "workspace:*", tsrs: "1.0.0" },
          }),
        },
      });

    it.effect("of a CLI the root lists, takes it out of the root too", () =>
      Effect.gen(function* () {
        const { exists, manifest, repo } = yield* listedInRoot("@acme/c", TestRepo.publicCli("c"));
        const outcome = yield* run(repo, ["pkg", "rm", "@acme/c", "--auto-confirm"]);
        expect(outcome.code).toBe(0);
        expect(yield* exists("/repo/packages/c")).toBe(false);
        expect((yield* manifest("")).devDependencies).toEqual({ tsrs: "1.0.0" });
        expect(outcome.stdout).toBe(
          "[removed] @acme/c at packages/c, and from the root's devDependencies",
        );
      }),
    );

    it.effect("of a CLI the root lists, says so in the question", () =>
      Effect.gen(function* () {
        const { repo } = yield* listedInRoot("@acme/c", TestRepo.publicCli("c"));
        const asked = yield* run(repo, ["pkg", "rm", "@acme/c"], {
          terminal: TestTerminal.inputText("n"),
        });
        expect(asked.code).toBe(0);
        expect(asked.frames.join("")).toContain(
          "Delete @acme/c (packages/c) and its entry in the root's devDependencies?",
        );
      }),
    );

    it.effect.each([
      { what: "at a version", listed: { devDependencies: { "@acme/c": "^1.0.0" } } },
      { what: "as a folder", listed: { devDependencies: { "@acme/c": "link:packages/c" } } },
      { what: "in another field", listed: { dependencies: { "@acme/c": "workspace:*" } } },
    ])("of a CLI the root lists $what, refuses", ({ listed }) =>
      Effect.gen(function* () {
        const root = JSON.stringify({ name: "monorepo", private: true, ...listed });
        const { commits, repo } = yield* inMemory({
          files: { ...TestRepo.PACKAGES, ...TestRepo.publicCli("c"), "/repo/package.json": root },
        });
        const outcome = yield* run(repo, ["pkg", "rm", "@acme/c", "--auto-confirm"]);
        expect(outcome.code).toBe(1);
        expect(outcome.stderr).toContain("@acme/c is still a dependency");
        expect(yield* commits).toEqual([]);
      }),
    );

    it.effect(
      "of a package others list, refuses naming each manifest and field that lists it",
      () =>
        Effect.gen(function* () {
          const { commits, repo } = yield* inMemory({
            files: {
              ...TestRepo.PACKAGES,
              ...TestRepo.privatePackage("y", { dependencies: { "@repo/foo": "workspace:*" } }),
              ...TestRepo.privatePackage("z", { devDependencies: { "@repo/foo": "workspace:*" } }),
            },
          });
          const outcome = yield* run(repo, ["pkg", "rm", "@repo/foo", "--auto-confirm"]);
          expect(outcome.code).toBe(1);
          expect(outcome.stderr).toContain(
            "ERROR\n  @repo/foo is still a dependency. Remove it from these first:\n  packages/y/package.json (dependencies)\n  packages/z/package.json (devDependencies)",
          );
          expect(yield* commits).toEqual([]);
        }),
    );

    it.effect("of rk itself, which the root lists to run it, refuses", () =>
      Effect.gen(function* () {
        const { repo } = yield* listedInRoot(
          "@camocado/repokit",
          TestRepo.publicCli("c", { name: "@camocado/repokit" }),
        );
        const outcome = yield* run(repo, ["pkg", "rm", "@camocado/repokit", "--auto-confirm"]);
        expect(outcome.code).toBe(1);
        expect(outcome.stderr).toContain("@camocado/repokit is still a dependency");
      }),
    );

    it.effect("of a CLI another package lists too, refuses naming only that one", () =>
      Effect.gen(function* () {
        const { commits, repo } = yield* listedInRoot("@acme/c", {
          ...TestRepo.publicCli("c"),
          ...TestRepo.privatePackage("foo", { devDependencies: { "@acme/c": "workspace:*" } }),
        });
        const outcome = yield* run(repo, ["pkg", "rm", "@acme/c", "--auto-confirm"]);
        expect(outcome.code).toBe(1);
        expect(outcome.stderr).toContain(
          "Remove it from these first:\n  packages/foo/package.json (devDependencies)",
        );
        expect(yield* commits).toEqual([]);
      }),
    );

    it.effect("of a library the root lists, refuses", () =>
      Effect.gen(function* () {
        const { repo } = yield* listedInRoot("@acme/a", {});
        const outcome = yield* run(repo, ["pkg", "rm", "@acme/a", "--auto-confirm"]);
        expect(outcome.code).toBe(1);
        expect(outcome.stderr).toContain("package.json (devDependencies)");
      }),
    );

    it.effect("at a terminal, lists the Repo's packages once, to ask and to remove", () =>
      Effect.gen(function* () {
        const { repo, timesListed } = yield* inMemory();
        const keys = Effect.all([ENTER, TestTerminal.inputText("y")]);
        expect((yield* run(repo, ["pkg", "rm"], { terminal: keys })).code).toBe(0);
        expect(yield* timesListed).toBe(1);
      }),
    );

    it.effect("of a name only a folder has, fails listing the packages it could remove", () =>
      Effect.gen(function* () {
        const { commits, repo } = yield* inMemory();
        const outcome = yield* run(repo, ["pkg", "rm", "foo", "--auto-confirm"]);
        expect(outcome.code).toBe(1);
        expect(outcome.stderr).toContain(
          "ERROR\n  no package in packages/ is named foo. Available: @acme/a (packages/a), @acme/b (packages/b), @repo/foo (packages/foo)",
        );
        expect(yield* commits).toEqual([]);
      }),
    );

    it.effect("with no package to remove, says where it looked", () =>
      Effect.gen(function* () {
        const { repo } = yield* inMemory({ files: TestRepo.EMPTY });
        const outcome = yield* run(repo, ["pkg", "rm"]);
        expect(outcome.code).toBe(1);
        expect(outcome.stderr).toContain("No removable packages in packages/ found");
      }),
    );

    it.effect("without a name or a terminal, refuses listing the packages it could remove", () =>
      Effect.gen(function* () {
        const { repo } = yield* inMemory();
        const outcome = yield* run(repo, ["pkg", "rm"]);
        expect(outcome.code).toBe(1);
        expect(outcome.stderr).toContain(
          "so pass <name>. Available: @acme/a (packages/a), @acme/b (packages/b), @repo/foo (packages/foo)\n  rk pkg rm <name> --auto-confirm",
        );
      }),
    );
  });

  describe("pkg add", () => {
    const ofKind = ["pkg", "add", "@repo/widget", "--kind", "library"];
    const args = [...ofKind, "--visibility", "private"];
    const widget = "/repo/packages/widget";
    const create = (file: string) => ({ _tag: "Create", path: `${widget}/${file}` });
    /** Every file of a private Library. */
    const created = [
      "package.json",
      "tsconfig.json",
      "README.md",
      ...TestRepo.STARTER_FILES.library,
    ].map(create);
    const dependencies = {
      peerDependencies: { effect: "catalog:peers" },
      devDependencies: {
        "@effect/platform-node": "catalog:effect",
        "@effect/vitest": "catalog:effect",
        "@types/node": "catalog:tooling",
        effect: "catalog:effect",
      },
    };

    /** A private and a public Library as `pkg add` creates them: their files and manifests. */
    const libraries = [
      {
        visibility: "private",
        name: "@repo/widget",
        files: created,
        manifest: {
          name: "@repo/widget",
          version: "0.0.0",
          private: true,
          type: "module",
          exports: {
            "./package.json": "./package.json",
            ".": "./src/index.ts",
            "./*": "./src/*.ts",
            "./internal/*": null,
            "./index": null,
            "./*/index": null,
          },
          imports: { "#src/*": "./src/*.ts" },
          ...dependencies,
        },
      },
      {
        visibility: "public",
        name: "@acme/widget",
        files: [...created, create("tsconfig.build.json")],
        manifest: {
          name: "@acme/widget",
          version: "0.0.0",
          type: "module",
          files: [
            "src/**/*.ts",
            "dist/**/*.js",
            "dist/**/*.js.map",
            "dist/**/*.d.ts",
            "dist/**/*.d.ts.map",
          ],
          exports: {
            "./package.json": "./package.json",
            ".": "./dist/index.js",
            "./*": "./dist/*.js",
            "./internal/*": null,
            "./index": null,
            "./*/index": null,
          },
          imports: { "#src/*": "./src/*.ts" },
          scripts: {
            build: "(rm -rf ./dist && tsrs -b tsconfig.build.json)",
            dev: "tsrs -b tsconfig.build.json --watch",
          },
          publishConfig: { access: "public" },
          engines: { node: ">=26.14" },
          ...dependencies,
        },
      },
    ];

    it.effect.each(libraries)(
      "a $visibility Library has exactly its files",
      ({ visibility, name, files }) =>
        Effect.gen(function* () {
          const { commits, repo } = yield* inMemory();
          const given = ["pkg", "add", name, "--kind", "library", "--visibility", visibility];
          expect((yield* run(repo, given)).code).toBe(0);
          const [commit] = yield* commits;
          const byPath = (all: ReadonlyArray<object>) =>
            all.map((one) => JSON.stringify(one)).sort();
          expect(byPath(commit?.changes ?? [])).toEqual(byPath(files));
        }),
    );

    it.effect.each(libraries)(
      "a $visibility Library has the config of its kind, and its name in its IDs, imports and examples",
      ({ visibility, name, files, manifest: expected }) =>
        Effect.gen(function* () {
          const { manifest, repo } = yield* inMemory();
          const given = ["pkg", "add", name, "--kind", "library", "--visibility", visibility];
          expect((yield* run(repo, given)).code).toBe(0);
          expect(yield* manifest("packages/widget")).toEqual(expected);
          const text = (file: string) => repo.draft.readFileString(`${widget}/${file}`);
          expect(JSON.parse(yield* text("tsconfig.json"))).toEqual({
            $schema: "https://json.schemastore.org/tsconfig",
            extends: "../../tsconfig.base.json",
            include: ["src/**/*.ts", "test/**/*.ts", "test/**/*.json"],
            compilerOptions: { types: ["node"] },
          });
          expect(yield* text("src/Greeter.ts")).toContain(`"~${name}/Greeter"`);
          expect(yield* text("src/Greeter.ts")).toContain(`from "${name}/Greeter"`);
          expect(yield* text("test/Greeter.test.ts")).toContain(`from "${name}/Greeter"`);
          const written = yield* Effect.forEach(files, ({ path }) =>
            repo.draft.readFileString(path),
          );
          expect(written.filter((contents) => contents.includes("@starter/"))).toEqual([]);
        }),
    );

    it.effect.each(libraries)(
      "a $visibility Library leaves pkg check nothing to find",
      ({ visibility, name, files }) =>
        Effect.gen(function* () {
          const { repo } = yield* inMemory();
          const given = ["pkg", "add", name, "--kind", "library", "--visibility", visibility];
          expect((yield* run(repo, given)).code).toBe(0);
          const written = yield* Effect.forEach(files, ({ path }) =>
            Effect.map(repo.draft.readFileString(path), (contents) => [path, contents] as const),
          );
          const after = yield* inMemory({
            files: { ...TestRepo.PACKAGES, ...Object.fromEntries(written) },
          });
          expect((yield* run(after.repo, ["pkg", "check"])).code).toBe(0);
        }),
    );

    it.effect("without --kind and without a terminal, refuses naming it", () =>
      Effect.gen(function* () {
        const { repo } = yield* inMemory();
        const outcome = yield* run(repo, ["pkg", "add", "@repo/widget"]);
        expect(outcome.code).toBe(1);
        expect(outcome.stderr).toContain(
          "so pass --kind. Available: library, cli\n  rk pkg add @repo/widget --kind <kind> --visibility <visibility>",
        );
      }),
    );

    it.effect(
      "without --visibility and without a terminal, refuses naming it, and adds nothing",
      () =>
        Effect.gen(function* () {
          const { commits, repo } = yield* inMemory();
          const outcome = yield* run(repo, ofKind);
          expect(outcome.code).toBe(1);
          expect(outcome.stderr).toContain(
            "so pass --visibility. Available: private, public\n  rk pkg add @repo/widget --kind library --visibility <visibility>",
          );
          expect(yield* commits).toEqual([]);
        }),
    );

    it.effect.each([
      {
        keys: Effect.all([ENTER, ENTER]),
        name: "widget",
        packageName: "@repo/widget",
        visibility: "private",
      },
      {
        keys: Effect.all([ENTER, DOWN, ENTER]),
        name: "widget",
        packageName: "@acme/widget",
        visibility: "public",
      },
    ])(
      "at a terminal, asks for the kind, then the visibility, private first: $visibility",
      ({ keys, name, packageName, visibility }) =>
        Effect.gen(function* () {
          const { repo } = yield* inMemory();
          const outcome = yield* run(repo, ["pkg", "add", name, "--json"], { terminal: keys });
          expect(outcome.code).toBe(0);
          expect(JSON.parse(outcome.stdout)).toMatchObject({
            kind: "library",
            visibility,
            packageName,
          });
        }),
    );

    it.effect.each([
      { visibility: "private", question: "? Package name: @repo/ › widget" },
      { visibility: "public", question: "? Package name: @acme/ › widget" },
    ])(
      "at a terminal, asks for the name after its scope, which can't be deleted: $visibility",
      ({ question, visibility }) =>
        Effect.gen(function* () {
          const { repo } = yield* inMemory();
          const unnamed = ["pkg", "add", "--kind", "library", "--visibility", visibility];
          // `answer` clears the line first, so a scope that could be deleted would be gone.
          const { frames } = yield* run(repo, unnamed, { terminal: answer("widget") });
          expect(frames.join("")).toContain(question);
        }),
    );

    it.effect("at a terminal, takes the full name too, as one pasted", () =>
      Effect.gen(function* () {
        const { manifest, repo } = yield* inMemory();
        const unnamed = ["pkg", "add", "--kind", "library", "--visibility", "private"];
        expect((yield* run(repo, unnamed, { terminal: answer("@repo/widget") })).code).toBe(0);
        expect((yield* manifest("packages/widget")).name).toBe("@repo/widget");
      }),
    );

    it.effect("a private package changes nothing in another, even one pkg check would fix", () =>
      Effect.gen(function* () {
        const drifted = TestRepo.privatePackage("foo", { exports: { "./*": "./src/*.ts" } });
        const { commits, repo } = yield* inMemory({ files: { ...TestRepo.PACKAGES, ...drifted } });
        expect((yield* run(repo, args)).code).toBe(0);
        expect((yield* commits).map((commit) => commit.changes)).toEqual([created]);
      }),
    );

    it.effect.each([
      {
        holding: "another package",
        taken: TestRepo.privatePackage("widget", { name: "@repo/thing" }),
      },
      { holding: "no package", taken: { [`${root}/packages/widget/notes.txt`]: "" } },
    ])("into a folder that holds $holding, refuses naming it, and adds nothing", ({ taken }) =>
      Effect.gen(function* () {
        const { commits, repo } = yield* inMemory({ files: { ...TestRepo.PACKAGES, ...taken } });
        const outcome = yield* run(repo, args);
        expect(outcome.code).toBe(1);
        expect(outcome.stderr).toContain("ERROR\n  packages/widget already exists");
        expect(yield* commits).toEqual([]);
      }),
    );

    it.effect("an unknown --visibility is a bad command line, under --json too", () =>
      Effect.gen(function* () {
        const { commits, repo } = yield* inMemory();
        const outcome = yield* run(repo, [...ofKind, "--visibility", "secret", "--json"]);
        expect(outcome.code).toBe(1);
        expect(outcome.stderr).toContain("--visibility");
        expect(yield* commits).toEqual([]);
      }),
    );

    it.effect("an unknown --visibility shows the help and the error, in text mode", () =>
      Effect.gen(function* () {
        const { repo } = yield* inMemory();
        const outcome = yield* run(repo, [...ofKind, "--visibility", "secret"]);
        expect(outcome.code).toBe(1);
        expect(outcome.stdout).toContain("USAGE");
        expect(outcome.stderr).toContain("--visibility");
      }),
    );

    it.effect("--json at a terminal still asks: Ctrl-C there exits 130 with stdout empty", () =>
      Effect.gen(function* () {
        const { repo } = yield* inMemory();
        const outcome = yield* run(repo, ["pkg", "add", "@repo/widget", "--json"], {
          terminal: Effect.void,
        });
        expect(outcome.code).toBe(130);
        expect(outcome.stdout).toBe("");
      }),
    );

    it.effect("--json --no-input at a terminal refuses, naming both flags in the command", () =>
      Effect.gen(function* () {
        const { repo } = yield* inMemory();
        const outcome = yield* run(repo, ["pkg", "add", "@repo/widget", "--json", "--no-input"], {
          terminal: Effect.void,
        });
        expect(outcome.code).toBe(1);
        expect(outcome.stderr).toContain(
          "rk pkg add @repo/widget --json --no-input --kind <kind> --visibility <visibility>",
        );
      }),
    );

    it.effect("installs, then formats each file it wrote", () =>
      Effect.gen(function* () {
        const { ran, repo } = yield* inMemory();
        expect((yield* run(repo, args)).code).toBe(0);
        expect(yield* ran).toEqual([
          TestToolchain.ToolCall.Install(),
          TestToolchain.ToolCall.Format({ files: created.map(({ path }) => path) }),
        ]);
      }),
    );

    it.effect("takes a name with spaces around it as the name", () =>
      Effect.gen(function* () {
        const { manifest, repo } = yield* inMemory();
        const given = [
          "pkg",
          "add",
          " @repo/widget ",
          "--kind",
          "library",
          "--visibility",
          "private",
        ];
        expect((yield* run(repo, given)).code).toBe(0);
        expect((yield* manifest("packages/widget")).name).toBe("@repo/widget");
      }),
    );

    it.effect("reports what it created, as text on stdout", () =>
      Effect.gen(function* () {
        const { repo } = yield* inMemory();
        const outcome = yield* run(repo, [...args, "--no-install"]);
        expect(outcome.code).toBe(0);
        expect(outcome.stdout).toBe("[created] private library @repo/widget at packages/widget");
        expect(outcome.stderr).toBe(
          "[next] run vp install to relink the repo's packages, then vp fmt to format what it wrote",
        );
      }),
    );

    it.effect.each([
      { flags: ["--dry-run"], dryRun: true },
      { flags: [], dryRun: false },
    ])("with $flags --json, reports each file and the tools it runs", ({ flags, dryRun }) =>
      Effect.gen(function* () {
        const { exists, repo } = yield* inMemory();
        const outcome = yield* run(repo, [...args, ...flags, "--json"]);
        expect(outcome.code).toBe(0);
        expect(JSON.parse(outcome.stdout)).toEqual({
          dryRun,
          changes: created,
          runs: ["vp install", "vp fmt"],
          userRuns: [],
          packageName: "@repo/widget",
          packagePath: widget,
          kind: "library",
          visibility: "private",
          linked: false,
        });
        expect(yield* exists(widget)).toBe(!dryRun);
      }),
    );

    describe("a CLI", () => {
      const addCli = (visibility: string, name = "my-cli", link = "--no-link") => [
        ...["pkg", "add", name, "--kind", "cli", "--visibility", visibility],
        link,
      ];
      const dir = "/repo/packages/my-cli";
      /** What a private and a public one's `package.json` share. */
      const shared = {
        version: "0.0.0",
        type: "module",
        exports: { "./package.json": "./package.json" },
        imports: { "#src/*": "./src/*.ts" },
        devDependencies: { "@camocado/clikit": "^0.0.0", ...dependencies.devDependencies },
      };
      const privateFiles = [
        "package.json",
        "tsconfig.json",
        "README.md",
        ...TestRepo.STARTER_FILES.cli,
      ];
      const privateCli = {
        visibility: "private",
        files: privateFiles,
        manifest: {
          ...shared,
          name: "@repo/my-cli",
          private: true,
          bin: { "my-cli": "./src/bin.ts" },
        },
      };
      const publicCli = {
        visibility: "public",
        files: [...privateFiles, "bin/bin.mjs", "vite.config.ts"],
        manifest: {
          ...shared,
          name: "@acme/my-cli",
          bin: { "my-cli": "./bin/bin.mjs" },
          files: [
            "bin/bin.mjs",
            "dist/bin.mjs",
            "dist/bin.mjs.map",
            "src/**/*.ts",
            "THIRD_PARTY_NOTICES.md",
          ],
          scripts: { build: "vp pack", dev: "vp pack --watch --no-clean" },
          publishConfig: { access: "public" },
          engines: { node: ">=26.14" },
        },
      };
      const clis = [privateCli, publicCli];
      /** The text of each of `files` of the new CLI, by its absolute path, as the run left it. */
      const read = (repo: InMemory, files: ReadonlyArray<string>) =>
        Effect.map(
          Effect.forEach(files, (file) =>
            Effect.map(
              repo.draft.readFileString(`${dir}/${file}`),
              (text) => [`${dir}/${file}`, text] as const,
            ),
          ),
          (entries): Readonly<Record<string, string>> => Object.fromEntries(entries),
        );

      it.effect.each(clis)("that is $visibility has exactly its files", ({ visibility, files }) =>
        Effect.gen(function* () {
          const { commits, repo } = yield* inMemory();
          expect((yield* run(repo, addCli(visibility))).code).toBe(0);
          const changes = (yield* commits).flatMap((commit) => commit.changes);
          expect(changes.map((change) => JSON.stringify(change)).sort()).toEqual(
            files.map((file) => JSON.stringify({ _tag: "Create", path: `${dir}/${file}` })).sort(),
          );
        }),
      );

      it.effect.each(clis)(
        "that is $visibility has the config of its kind",
        ({ visibility, manifest: expected }) =>
          Effect.gen(function* () {
            const { manifest, repo } = yield* inMemory();
            expect((yield* run(repo, addCli(visibility))).code).toBe(0);
            expect(yield* manifest("packages/my-cli")).toEqual(expected);
            expect(JSON.parse(yield* repo.draft.readFileString(`${dir}/tsconfig.json`))).toEqual({
              $schema: "https://json.schemastore.org/tsconfig",
              extends: "../../tsconfig.base.json",
              include: ["src/**/*.ts", "test/**/*.ts", "test/**/*.json", "vite.config.ts"],
              compilerOptions: { types: ["node"] },
            });
          }),
      );

      it.effect.each(clis)(
        "that is $visibility leaves pkg check nothing to find",
        ({ visibility, files }) =>
          Effect.gen(function* () {
            const { repo } = yield* inMemory();
            expect((yield* run(repo, addCli(visibility))).code).toBe(0);
            const after = yield* inMemory({
              files: { ...TestRepo.PACKAGES, ...(yield* read(repo, files)) },
            });
            expect((yield* run(after.repo, ["pkg", "check"])).code).toBe(0);
          }),
      );

      it.effect.each([{ name: "my-cli" }, { name: "mycli-tools" }])(
        "named $name has a command of that name, and no placeholder left",
        ({ name }) =>
          Effect.gen(function* () {
            const { repo } = yield* inMemory();
            expect((yield* run(repo, addCli("private", name))).code).toBe(0);
            const texts = yield* Effect.forEach(privateFiles, (file) =>
              repo.draft.readFileString(`/repo/packages/${name}/${file}`),
            );
            expect(texts.join("\n")).toMatch(new RegExp(`Command\\.make\\(\\s*"${name}"`));
            expect(texts.filter((text) => /@starter|"mycli"/.test(text))).toEqual([]);
          }),
      );

      it.effect("is reported as a CLI, in text", () =>
        Effect.gen(function* () {
          const { repo } = yield* inMemory();
          const outcome = yield* run(repo, addCli("private"));
          expect(outcome.code).toBe(0);
          expect(outcome.stdout).toBe("[created] private CLI @repo/my-cli at packages/my-cli");
        }),
      );

      it.effect.each([
        {
          visibility: "private",
          run: "node packages/my-cli/src/bin.ts --help",
          name: "@repo/my-cli",
        },
        {
          visibility: "public",
          run: "vpr build, then node packages/my-cli/bin/bin.mjs --help",
          name: "@acme/my-cli",
        },
      ])(
        "that is $visibility and not linked says on stderr how to run it, at once and by name",
        ({ visibility, run: command, name }) =>
          Effect.gen(function* () {
            const { repo } = yield* inMemory();
            const outcome = yield* run(repo, addCli(visibility));
            expect(outcome.code).toBe(0);
            expect(outcome.stderr.split("\n")).toEqual([
              `[next] run ${command} to try it`,
              `[next] to run it as my-cli, add "${name}": "workspace:*" to the root's devDependencies, then run vp install and vp exec my-cli --help`,
            ]);
          }),
      );

      it.effect("made public is the same as one created public", () =>
        Effect.gen(function* () {
          const added = yield* inMemory();
          expect((yield* run(added.repo, addCli("private"))).code).toBe(0);
          const before = yield* read(added.repo, privateCli.files);
          const made = yield* inMemory({ files: { ...TestRepo.PACKAGES, ...before } });
          expect((yield* run(made.repo, ["pkg", "make-public", "@repo/my-cli"])).code).toBe(0);
          const created = yield* inMemory();
          expect((yield* run(created.repo, addCli("public"))).code).toBe(0);

          const parsed = (files: Readonly<Record<string, string>>) => ({
            ...files,
            [`${dir}/package.json`]: JSON.parse(files[`${dir}/package.json`] ?? ""),
          });
          expect(parsed(yield* read(made.repo, publicCli.files))).toEqual(
            parsed(yield* read(created.repo, publicCli.files)),
          );
        }),
      );

      it.effect.each([{ visibility: "private" }, { visibility: "public" }])(
        "that is $visibility lists CliKit at workspace:* when it is a package of the Repo",
        ({ visibility }) =>
          Effect.gen(function* () {
            const clikit = TestRepo.publicPackage("clikit", { json: { name: "@camocado/clikit" } });
            const { manifest, repo } = yield* inMemory({
              files: { ...TestRepo.PACKAGES, ...clikit },
            });
            expect((yield* run(repo, addCli(visibility))).code).toBe(0);
            expect((yield* manifest("packages/my-cli")).devDependencies).toMatchObject({
              "@camocado/clikit": "workspace:*",
            });
          }),
      );

      const unlinked = ["pkg", "add", "my-cli", "--kind", "cli", "--visibility", "private"];

      it.effect.each([
        { visibility: "private", name: "@repo/my-cli", run: "vp exec my-cli --help" },
        {
          visibility: "public",
          name: "@acme/my-cli",
          run: "vpr build, then vp exec my-cli --help",
        },
      ])(
        "that is $visibility, with --link, is in the root's devDependencies and runs by name",
        ({ visibility, name, run: command }) =>
          Effect.gen(function* () {
            const { manifest, repo } = yield* inMemory();
            const outcome = yield* run(repo, addCli(visibility, "my-cli", "--link"));
            expect(outcome.code).toBe(0);
            expect((yield* manifest("")).devDependencies).toEqual({
              [name]: "workspace:*",
              "@effect/tsgo": "1.0.0",
              tsrs: "1.0.0",
            });
            expect(outcome.stderr).toBe(`[next] run ${command} to try it`);
          }),
      );

      it.effect.each([
        { answer: "yes, where it starts", keys: ENTER, linked: true },
        { answer: "no", keys: Effect.all([DOWN, ENTER]), linked: false },
      ])("at a terminal, asks whether to install it: $answer", ({ keys, linked }) =>
        Effect.gen(function* () {
          const { manifest, repo } = yield* inMemory();
          const outcome = yield* run(repo, [...unlinked, "--json"], { terminal: keys });
          expect(outcome.code).toBe(0);
          expect(JSON.parse(outcome.stdout)).toMatchObject({ linked });
          expect("@repo/my-cli" in (yield* manifest("")).devDependencies).toBe(linked);
          expect(outcome.frames.join("")).toContain("no    leaves the root as it is");
          expect(outcome.frames.join("")).toContain(
            "yes   lists my-cli in the root's package.json, so vp exec my-cli runs it",
          );
        }),
      );

      it.effect("without --link and without a terminal, refuses naming it, and adds nothing", () =>
        Effect.gen(function* () {
          const { commits, repo } = yield* inMemory();
          const outcome = yield* run(repo, unlinked);
          expect(outcome.code).toBe(1);
          expect(outcome.stderr).toContain(
            "so pass --link or --no-link\n  rk pkg add my-cli --kind cli --visibility private <--link|--no-link>",
          );
          expect(yield* commits).toEqual([]);
        }),
      );

      it.effect("--link over a version from npm in the root is refused, and adds nothing", () =>
        Effect.gen(function* () {
          const { commits, repo } = yield* inMemory({
            files: {
              ...TestRepo.PACKAGES,
              "/repo/package.json": JSON.stringify({
                name: "monorepo",
                private: true,
                dependencies: { "@repo/my-cli": "^1.0.0" },
              }),
            },
          });
          const outcome = yield* run(repo, [...unlinked, "--link"]);
          expect(outcome.code).toBe(1);
          expect(outcome.stderr).toContain("monorepo installs @repo/my-cli from npm (^1.0.0)");
          expect(yield* commits).toEqual([]);
        }),
      );

      it.effect("--link is refused for a library, before anything is asked", () =>
        Effect.gen(function* () {
          const { commits, repo } = yield* inMemory();
          const outcome = yield* run(repo, ["pkg", "add", "--kind", "library", "--link"]);
          expect(outcome.code).toBe(1);
          expect(outcome.stderr).toContain("--link is only for a CLI");
          expect(yield* commits).toEqual([]);
        }),
      );

      it.effect("linked, then made public, is in the root under its new name", () =>
        Effect.gen(function* () {
          const added = yield* inMemory();
          expect((yield* run(added.repo, [...unlinked, "--link"])).code).toBe(0);
          const files = {
            ...TestRepo.PACKAGES,
            ...(yield* read(added.repo, privateCli.files)),
            "/repo/package.json": yield* added.repo.draft.readFileString("/repo/package.json"),
          };
          const made = yield* inMemory({ files });
          expect((yield* run(made.repo, ["pkg", "make-public", "@repo/my-cli"])).code).toBe(0);
          const { devDependencies } = yield* made.manifest("");
          expect(devDependencies).toHaveProperty("@acme/my-cli", "workspace:*");
          expect(devDependencies).not.toHaveProperty("@repo/my-cli");
        }),
      );

      it.effect("gives its kind in the JSON Result", () =>
        Effect.gen(function* () {
          const { repo } = yield* inMemory();
          const outcome = yield* run(repo, [...addCli("private"), "--json"]);
          expect(outcome.code).toBe(0);
          expect(JSON.parse(outcome.stdout)).toMatchObject({
            kind: "cli",
            packageName: "@repo/my-cli",
          });
        }),
      );

      it.effect("is the second kind a terminal offers", () =>
        Effect.gen(function* () {
          const { manifest, repo } = yield* inMemory();
          const keys = Effect.all([DOWN, ENTER, ENTER, ENTER]);
          expect((yield* run(repo, ["pkg", "add", "my-cli"], { terminal: keys })).code).toBe(0);
          expect(yield* manifest("packages/my-cli")).toHaveProperty("bin");
        }),
      );
    });
  });

  describe("pkg add's folder", () => {
    // With its visibility, so the folder is all there is to ask.
    const given = "pkg add @repo/widget --kind library --visibility private";
    const args = given.split(" ");
    /** A Repo whose workspace has `patterns`. */
    const having = (...patterns: ReadonlyArray<string>) => inMemory({ patterns });

    it.effect.each([
      { patterns: ["packages/*"], created: "packages/widget" },
      { patterns: ["./packages/**/"], created: "packages/widget" },
      // One folder, whichever pattern reaches it.
      { patterns: ["packages/*", "packages/**"], created: "packages/widget" },
      // Outside packages/, or with no one place for a package, a pattern gives none.
      { patterns: ["lib/*", "apps/*", "packages/*/*", "packages/*"], created: "packages/widget" },
      { patterns: ["{apps,packages}/*"], created: "packages/widget" },
    ])("with $patterns creates $created, asking nobody", ({ patterns, created }) =>
      Effect.gen(function* () {
        const { exists, repo } = yield* having(...patterns);
        // A question would meet an ended input and exit 130.
        const machine = { terminal: Effect.void };
        expect((yield* run(repo, args, machine)).code).toBe(0);
        expect(yield* exists(`/repo/${created}/package.json`)).toBe(true);
      }),
    );

    it.effect("with several, a group's among them, is picked at a terminal", () =>
      Effect.gen(function* () {
        const { exists, repo } = yield* having("packages/*", "packages/tooling/*");
        expect((yield* run(repo, args, { terminal: Effect.all([DOWN, ENTER]) })).code).toBe(0);
        expect(yield* exists("/repo/packages/tooling/widget/package.json")).toBe(true);
      }),
    );

    it.effect.each([
      { patterns: ["packages/*", "packages/tooling/*"] },
      // Only a pattern under packages/ that takes any name gives a folder, however it is written.
      {
        patterns: [
          ...["ai-docs", "lib/*", "packages/*", "./packages/tooling/*"],
          ...["packages/*/*", "!packages/old-*"],
        ],
      },
    ])("with several, from $patterns, and no terminal, refuses listing them", ({ patterns }) =>
      Effect.gen(function* () {
        const { repo } = yield* having(...patterns);
        const outcome = yield* run(repo, args);
        expect(outcome.code).toBe(1);
        expect(outcome.stderr).toContain(
          `so pass --dir. Available: packages, packages/tooling\n  rk ${given} --dir <dir>`,
        );
      }),
    );

    it.effect("with several, takes the one --dir names", () =>
      Effect.gen(function* () {
        const { exists, repo } = yield* having("packages/*", "packages/tooling/*");
        const dir = ["--dir", "./packages/tooling/"];
        expect((yield* run(repo, [...args, ...dir])).code).toBe(0);
        expect(yield* exists("/repo/packages/tooling/widget/package.json")).toBe(true);
      }),
    );

    // pnpm lists a package in each, though none of these is offered.
    it.effect.each([
      { patterns: ["packages/**"] },
      { patterns: ["packages/*/*"] },
      { patterns: ["packages/*", "packages/{tooling,ui}/*"] },
    ])("may be any that $patterns list a package in", ({ patterns }) =>
      Effect.gen(function* () {
        const { exists, repo } = yield* having(...patterns);
        const outcome = yield* run(repo, [...args, "--dir", "packages/tooling"]);
        expect(outcome.code).toBe(0);
        expect(yield* exists("/repo/packages/tooling/widget/package.json")).toBe(true);
      }),
    );

    it.effect.each([
      { dir: "packages/ui", patterns: ["packages/*"] },
      { dir: "packages/tooling", patterns: ["packages/**", "!packages/tooling/**"] },
      { dir: "packages/../lib", patterns: ["packages/**", "lib/*"] },
    ])("refuses $dir, which $patterns list no package in", ({ dir, patterns }) =>
      Effect.gen(function* () {
        const { commits, repo } = yield* having(...patterns);
        const outcome = yield* run(repo, [...args, "--dir", dir]);
        expect(outcome.code).toBe(1);
        expect(outcome.stderr).toContain(`${dir} is not a folder a new package can go in`);
        expect(yield* commits).toEqual([]);
      }),
    );

    it.effect("refuses a name a pattern keeps out of the Repo, and creates nothing", () =>
      Effect.gen(function* () {
        const { commits, repo } = yield* having("packages/*", "!packages/wid*");
        const outcome = yield* run(repo, args);
        expect(outcome.code).toBe(1);
        expect(outcome.stderr).toContain(
          "ERROR\n  the Workspace pattern !packages/wid* keeps packages/widget out of the Repo: give the package another name or folder, or change the pattern",
        );
        expect(yield* commits).toEqual([]);
      }),
    );

    it.effect("holding a package's name that another folder has, refuses naming that folder", () =>
      Effect.gen(function* () {
        const { commits, repo } = yield* inMemory({
          files: { ...TestRepo.PACKAGES, ...TestRepo.privatePackage("widget") },
          patterns: ["packages/*", "packages/tooling/*"],
        });
        const outcome = yield* run(repo, [...args, "--dir", "packages/tooling"]);
        expect(outcome.code).toBe(1);
        expect(outcome.stderr).toContain(
          "ERROR\n  @repo/widget is already the name of the package in packages/widget",
        );
        expect(yield* commits).toEqual([]);
      }),
    );

    it.effect("outside packages/ is refused, listing those it can be", () =>
      Effect.gen(function* () {
        const { commits, repo } = yield* inMemory();
        const outcome = yield* run(repo, [...args, "--dir", "apps"]);
        expect(outcome.code).toBe(1);
        expect(outcome.stderr).toContain(
          "apps is not a folder a new package can go in: one under packages/ that a Workspace pattern reaches whatever the package's name. Available: packages",
        );
        expect(yield* commits).toEqual([]);
      }),
    );

    it.effect("with no pattern that gives one under packages/, fails saying so", () =>
      Effect.gen(function* () {
        const { repo } = yield* having("apps/*", "packages/*/*");
        const outcome = yield* run(repo, args);
        expect(outcome.code).toBe(1);
        expect(outcome.stderr).toContain("No folder for a new package in packages/ found");
      }),
    );
  });

  describe("pkg add --visibility public", () => {
    /** Run `pkg add` for a public package named `name`. */
    const addPublic = (repo: InMemory, name: string) =>
      run(repo, ["pkg", "add", name, "--kind", "library", "--visibility", "public"]);

    it.effect("says to build it before its tests, which import it from dist/", () =>
      Effect.gen(function* () {
        const { repo } = yield* inMemory();
        const outcome = yield* addPublic(repo, "@acme/widget");
        expect(outcome.code).toBe(0);
        expect(outcome.stderr).toBe(
          "[next] run vpr build, then vp test: its tests import it by name, from the dist/ a build writes",
        );
      }),
    );

    it.effect("a private library needs no build to test, so says nothing of one", () =>
      Effect.gen(function* () {
        const { repo } = yield* inMemory();
        const outcome = yield* run(repo, [
          "pkg",
          "add",
          "@repo/widget",
          "--kind",
          "library",
          "--visibility",
          "private",
        ]);
        expect(outcome.code).toBe(0);
        expect(outcome.stderr).toBe("");
      }),
    );

    it.effect("adds a package npm can publish", () =>
      Effect.gen(function* () {
        const { exists, manifest, repo } = yield* inMemory();
        const outcome = yield* addPublic(repo, "@acme/widget");
        expect(outcome.code).toBe(0);
        const created = yield* manifest("packages/widget");
        expect(created).toMatchObject({
          name: "@acme/widget",
          publishConfig: { access: "public" },
        });
        expect(created).not.toHaveProperty("private");
        expect(yield* exists("/repo/packages/widget/tsconfig.build.json")).toBe(true);
        expect(outcome.stdout).toBe("[created] public library @acme/widget at packages/widget");
      }),
    );

    it.effect.each([
      { kind: "library", visibility: "private", name: "@repo/widget" },
      { kind: "library", visibility: "public", name: "@acme/widget" },
      { kind: "cli", visibility: "private", name: "@repo/widget" },
      { kind: "cli", visibility: "public", name: "@acme/widget" },
    ])(
      "starts the README of a $visibility $kind with its name, and a hint no page shows",
      ({ kind, visibility, name }) =>
        Effect.gen(function* () {
          const { repo } = yield* inMemory();
          const flags = ["--kind", kind, "--visibility", visibility];
          const link = kind === "cli" ? ["--no-link"] : [];
          const outcome = yield* run(repo, ["pkg", "add", "widget", ...flags, ...link]);
          expect(outcome.code).toBe(0);
          const readme = yield* repo.draft.readFileString("/repo/packages/widget/README.md");
          expect(readme).toMatch(new RegExp(`^# ${name}\n\n<!-- .+ -->\n$`));
        }),
    );

    it.effect("leaves the root AI docs as they are", () =>
      Effect.gen(function* () {
        const { commits, repo } = yield* inMemory({
          files: { ...TestRepo.PACKAGES, ...ROOT_AI_DOCS },
        });
        expect((yield* addPublic(repo, "@acme/widget")).code).toBe(0);
        const paths = (yield* commits).flatMap(({ changes }) => changes.map(({ path }) => path));
        expect(paths.filter((path) => !path.startsWith("/repo/packages/widget/"))).toEqual([]);
      }),
    );

    it.effect("leaves doctor nothing to find", () =>
      Effect.gen(function* () {
        const { commits, repo } = yield* inMemory();
        expect((yield* addPublic(repo, "@acme/widget")).code).toBe(0);
        const paths = (yield* commits).flatMap(({ changes }) => changes.map(({ path }) => path));
        const written = yield* Effect.forEach(paths, (path) =>
          Effect.map(repo.draft.readFileString(path), (text) => [path, text] as const),
        );
        const after = yield* inMemory({
          files: { ...BUILT, ...Object.fromEntries(written), ...buildOf("widget", "index") },
          exec: fakeCompiler,
        });
        const outcome = yield* run(after.repo, ["doctor"]);
        expect(outcome.stderr).toBe("");
        expect(outcome.code).toBe(0);
      }),
    );

    it.effect.each([
      {
        name: "@repo/widget",
        problem:
          'ERROR\n  @repo/widget is outside the public scope @acme, which every public package under packages/ is named in, as pkg check checks; name it @acme/widget, or change "publicScope" in .rk/settings.json',
      },
      { name: "@Acme/widget", problem: "@Acme is not a valid scope" },
    ])("refuses $name, naming its scope as the problem", ({ name, problem }) =>
      Effect.gen(function* () {
        const { commits, repo } = yield* inMemory();
        const outcome = yield* addPublic(repo, name);
        expect(outcome.code).toBe(1);
        expect(outcome.stderr).toContain(problem);
        expect(yield* commits).toEqual([]);
      }),
    );
  });

  describe("a package's folder", () => {
    it.effect("fails pkg check when it isn't named for the package, which --fix leaves", () =>
      Effect.gen(function* () {
        for (const args of [["pkg", "check"], ["pkg", "check", "--fix"], ["doctor"]]) {
          const { commits, repo } = yield* inMemory({
            files: {
              ...TestRepo.PACKAGES,
              ...TestRepo.privatePackage("widget", { name: "@repo/gadget" }),
            },
          });
          const outcome = yield* run(repo, args);
          expect(outcome.code).toBe(1);
          expect(outcome.stderr).toContain(
            "[packages/widget/package.json]: is named @repo/gadget, but its folder is named widget\n",
          );
          expect(yield* commits).toEqual([]);
        }
      }),
    );
  });

  describe("the private scope", () => {
    const stray = {
      "/repo/packages/stray/package.json": JSON.stringify({ name: "@other/stray", private: true }),
    };

    it.effect("fails pkg check for a private package outside it, which --fix doesn't rename", () =>
      Effect.gen(function* () {
        for (const args of [["pkg", "check"], ["pkg", "check", "--fix"], ["doctor"]]) {
          const { manifest, repo } = yield* inMemory({ files: { ...TestRepo.PACKAGES, ...stray } });
          const outcome = yield* run(repo, args);
          expect(outcome.code).toBe(1);
          expect((yield* manifest("packages/stray")).name).toBe("@other/stray");
          const reported = outcome.stderr.match(/private package @other\/stray has scope @other/g);
          expect(reported).toHaveLength(1);
          expect(outcome.stderr).toContain(
            '[packages/stray/package.json]: private package @other/stray has scope @other, which does not match "privateScope": "@repo" in .rk/settings.json\n    rename it to @repo/stray',
          );
        }
      }),
    );

    it.effect("fails pkg check for a private package with no scope, naming the rename", () =>
      Effect.gen(function* () {
        const { repo } = yield* inMemory({
          files: { ...TestRepo.PACKAGES, ...TestRepo.privatePackage("bar", { name: "bar" }) },
        });
        const outcome = yield* run(repo, ["pkg", "check"]);
        expect(outcome.code).toBe(1);
        expect(outcome.stderr).toContain(
          '[packages/bar/package.json]: private package bar has no scope, but "privateScope": "@repo" in .rk/settings.json sets one\n    rename it to @repo/bar',
        );
      }),
    );

    const add = (kind: string) => ["pkg", "add", "--kind", kind, "--visibility", "private"];

    it.effect("has pkg add refuse a name given outside it, before it asks anything else", () =>
      Effect.gen(function* () {
        const { commits, repo } = yield* inMemory();
        // A question would meet an ended input and interrupt the run (130).
        const machine = { terminal: Effect.void };
        const outcome = yield* run(repo, [...add("cli"), "@acme/widget"], machine);
        expect(outcome.code).toBe(1);
        expect(outcome.stderr).toContain(
          'ERROR\n  @acme/widget is outside the private scope @repo, which every private package under packages/ is named in, as pkg check checks; name it @repo/widget, or change "privateScope" in .rk/settings.json',
        );
        expect(yield* commits).toEqual([]);
      }),
    );

    it.effect.each([
      { asks: "the folder", args: [...add("cli"), "@acme/widget"] },
      { asks: "the kind", args: ["pkg", "add", "@acme/widget", "--visibility", "private"] },
    ])("has pkg add refuse a name given outside it before it asks for $asks", ({ args }) =>
      Effect.gen(function* () {
        const { commits, repo } = yield* inMemory({
          patterns: ["packages/*", "packages/tooling/*"],
        });
        const machine = { terminal: Effect.void };
        const outcome = yield* run(repo, args, machine);
        expect(outcome.code).toBe(1);
        expect(outcome.stderr).toContain("@acme/widget is outside the private scope @repo");
        expect(yield* commits).toEqual([]);
      }),
    );

    it.effect("has pkg add refuse a name given outside it once the visibility is picked", () =>
      Effect.gen(function* () {
        const { commits, repo } = yield* inMemory({
          patterns: ["packages/*", "packages/tooling/*"],
        });
        // Private is first. Asking for the folder next would interrupt the run.
        const args = ["pkg", "add", "@acme/widget", "--kind", "library"];
        const outcome = yield* run(repo, args, { terminal: ENTER });
        expect(outcome.code).toBe(1);
        expect(outcome.stderr).toContain("@acme/widget is outside the private scope @repo");
        expect(yield* commits).toEqual([]);
      }),
    );

    it.effect("has pkg add's question take no name outside it", () =>
      Effect.gen(function* () {
        const { manifest, repo } = yield* inMemory();
        const keys = Effect.all([answer("@acme/widget"), answer("widget")]);
        expect((yield* run(repo, add("library"), { terminal: keys })).code).toBe(0);
        expect((yield* manifest("packages/widget")).name).toBe("@repo/widget");
      }),
    );
  });

  describe("pkg make-public", () => {
    /** The `package.json` of `@repo/foo`, private. */
    const FOO = JSON.stringify({ name: "@repo/foo", private: true });
    const changes = [
      { _tag: "Update", path: "/repo/packages/foo/package.json" },
      { _tag: "Create", path: "/repo/packages/foo/tsconfig.build.json" },
    ];

    it.effect("renames the package into the public scope, and says so", () =>
      Effect.gen(function* () {
        const { commits, manifest, repo } = yield* inMemory();
        const outcome = yield* run(repo, ["pkg", "make-public", "@repo/foo"]);
        expect(outcome.code).toBe(0);
        expect(yield* manifest("packages/foo")).toMatchObject({ name: "@acme/foo" });
        expect(yield* manifest("packages/foo")).not.toHaveProperty("private");
        expect(outcome.stdout).toBe("[made public] @repo/foo is now @acme/foo");
        expect(outcome.stderr).toContain("[next] run vpr build: ");
        expect(yield* commits).toMatchObject([{ runs: ["vp install", "vp fmt"], userRuns: [] }]);
      }),
    );

    it.effect(
      "--no-install commits without the install, and says on stderr to install, then format",
      () =>
        Effect.gen(function* () {
          const { commits, repo } = yield* inMemory();
          const outcome = yield* run(repo, ["pkg", "make-public", "@repo/foo", "--no-install"]);
          expect(outcome.code).toBe(0);
          expect(yield* commits).toMatchObject([{ runs: [], userRuns: ["vp install", "vp fmt"] }]);
          expect(outcome.stderr).toMatch(/vp install.*vp fmt/);
        }),
    );

    it.effect("an install that fails fails the command, naming it, and formats nothing", () =>
      Effect.gen(function* () {
        const { failNext, ran, repo } = yield* inMemory();
        const error = CliKitError.ProcessExited.make({ command: "vp install", exitCode: 1 });
        yield* failNext(TestToolchain.Failure.Install({ error }));
        const outcome = yield* run(repo, ["pkg", "make-public", "@repo/foo"]);
        expect(outcome.code).toBe(1);
        expect(outcome.stderr).toContain("vp install exited with 1");
        expect(yield* ran).toEqual([TestToolchain.ToolCall.Install()]);
      }),
    );

    it.effect("a format that fails after the install fails the command, naming it", () =>
      Effect.gen(function* () {
        const { failNext, repo } = yield* inMemory();
        const error = CliKitError.ProcessExited.make({ command: "vp fmt", exitCode: 1 });
        yield* failNext(TestToolchain.Failure.Format({ error }));
        const outcome = yield* run(repo, ["pkg", "make-public", "@repo/foo"]);
        expect(outcome.code).toBe(1);
        expect(outcome.stderr).toContain("vp fmt exited with 1");
      }),
    );

    it.effect.each([
      {
        failed: "vp install",
        failure: TestToolchain.Failure.Install,
        left: ["vp install", "vp fmt"],
      },
      { failed: "vp fmt", failure: TestToolchain.Failure.Format, left: ["vp fmt"] },
    ])("a $failed that fails names each file written, and what is left to run", (options) =>
      Effect.gen(function* () {
        const { failed, failure, left } = options;
        const { failNext, repo } = yield* inMemory();
        const error = CliKitError.ProcessExited.make({ command: failed, exitCode: 1 });
        yield* failNext(failure({ error }));
        const { stderr } = yield* run(repo, ["pkg", "make-public", "@repo/foo"]);
        expect(stderr).toContain("packages/foo/package.json");
        expect(
          stderr
            .split("\n")
            .at(-1)
            ?.match(/vp \w+/g),
        ).toEqual(left);
      }),
    );

    it.effect.each([
      { flags: ["--dry-run", "--no-install"], dryRun: true },
      { flags: ["--no-install"], dryRun: false },
    ])("with $flags --json, reports the rename and the tools it leaves", ({ flags, dryRun }) =>
      Effect.gen(function* () {
        const { manifest, repo } = yield* inMemory();
        const outcome = yield* run(repo, ["pkg", "make-public", "@repo/foo", ...flags, "--json"]);
        expect(outcome.code).toBe(0);
        expect(JSON.parse(outcome.stdout)).toEqual({
          _tag: "MadePublic",
          dryRun,
          changes,
          runs: [],
          userRuns: ["vp install", "vp fmt"],
          from: "@repo/foo",
          to: "@acme/foo",
        });
        expect((yield* manifest("packages/foo")).name).toBe(dryRun ? "@repo/foo" : "@acme/foo");
      }),
    );

    it.effect(
      "leaves AI docs that don't name the package, the root's and its own, as they are",
      () =>
        Effect.gen(function* () {
          const { commits, repo } = yield* inMemory({
            files: {
              ...TestRepo.PACKAGES,
              ...ROOT_AI_DOCS,
              "/repo/packages/foo/ai-docs/GUIDE.md": "# Guide\n",
            },
          });
          expect((yield* run(repo, ["pkg", "make-public", "@repo/foo"])).code).toBe(0);
          expect(yield* commits).toMatchObject([{ changes }]);
        }),
    );

    it.effect("leaves pkg check, ai-doc check and md check nothing to find", () =>
      Effect.gen(function* () {
        const { commits, repo } = yield* inMemory();
        expect((yield* run(repo, ["pkg", "make-public", "@repo/foo"])).code).toBe(0);
        const written = yield* Effect.forEach(
          (yield* commits).flatMap(({ changes }) => changes),
          ({ path }) =>
            Effect.map(repo.draft.readFileString(path), (text) => [path, text] as const),
        );
        const after = yield* inMemory({
          files: { ...TestRepo.PACKAGES, ...Object.fromEntries(written) },
        });
        for (const command of [
          ["pkg", "check"],
          ["ai-doc", "check"],
          ["md", "check"],
        ]) {
          const outcome = yield* run(after.repo, command);
          expect({ command, stderr: outcome.stderr }).toEqual({ command, stderr: "" });
        }
      }),
    );

    it.effect("on a package that is already public, succeeds and changes nothing", () =>
      Effect.gen(function* () {
        const { commits, repo } = yield* inMemory();
        const outcome = yield* run(repo, ["pkg", "make-public", "@acme/a"]);
        expect(outcome.code).toBe(0);
        expect(outcome.stdout).toBe("[already public] packages/a; nothing to change");
        expect(yield* commits).toEqual([]);
      }),
    );

    it.effect("already public, under --json, is its own result", () =>
      Effect.gen(function* () {
        const { repo } = yield* inMemory();
        const outcome = yield* run(repo, ["pkg", "make-public", "@acme/a", "--json"]);
        expect(outcome.code).toBe(0);
        expect(JSON.parse(outcome.stdout)).toEqual({
          _tag: "AlreadyPublic",
          path: "/repo/packages/a",
        });
      }),
    );

    it.effect("of a package that depends on private ones, refuses listing them", () =>
      Effect.gen(function* () {
        const { commits, repo } = yield* inMemory({
          files: {
            ...TestRepo.PACKAGES,
            ...TestRepo.privatePackage("foo", { dependencies: { "@repo/bar": "workspace:*" } }),
            ...TestRepo.privatePackage("bar", { exports: { ".": "./src/index.ts" } }),
          },
        });
        const outcome = yield* run(repo, ["pkg", "make-public", "@repo/foo"]);
        expect(outcome.code).toBe(1);
        expect(outcome.stderr).toContain(
          "ERROR\n  packages/foo depends on private packages, make them public first: @repo/bar",
        );
        expect(yield* commits).toEqual([]);
      }),
    );

    it.effect("of a package whose public name another has, refuses naming its folder", () =>
      Effect.gen(function* () {
        const { commits, repo } = yield* inMemory({
          files: {
            ...TestRepo.PACKAGES,
            ...TestRepo.privatePackage("tooling/a", { name: "@repo/a" }),
          },
        });
        const outcome = yield* run(repo, ["pkg", "make-public", "@repo/a"]);
        expect(outcome.code).toBe(1);
        expect(outcome.stderr).toContain(
          "ERROR\n  @acme/a is already the name of the package in packages/a",
        );
        expect(yield* commits).toEqual([]);
      }),
    );

    it.effect("of a package that depends on an app, refuses saying nothing may", () =>
      Effect.gen(function* () {
        const { commits, repo } = yield* inMemory({
          files: {
            ...TestRepo.PACKAGES,
            ...TestRepo.privatePackage("foo", { dependencies: { "@repo/web": "workspace:*" } }),
            [`${root}/apps/web/package.json`]: JSON.stringify({ name: "@repo/web", private: true }),
          },
        });
        const outcome = yield* run(repo, ["pkg", "make-public", "@repo/foo"]);
        expect(outcome.code).toBe(1);
        expect(outcome.stderr).toContain(
          "ERROR\n  packages/foo depends on apps, which nothing may depend on: @repo/web; move what it uses into a package under packages/, and depend on that",
        );
        expect(yield* commits).toEqual([]);
      }),
    );

    it.effect(
      "of a package with no scope, refuses saying to give it one, and changes nothing",
      () =>
        Effect.gen(function* () {
          const { commits, repo } = yield* inMemory({
            files: {
              ...TestRepo.PACKAGES,
              ...TestRepo.privatePackage("utils", { name: "utils" }),
              "/repo/packages/a/README.md": "Its code is in src/utils.\n",
            },
          });
          const outcome = yield* run(repo, ["pkg", "make-public", "utils"]);
          expect(outcome.code).toBe(1);
          expect(outcome.stderr).toContain(
            "ERROR\n  utils has no scope, and rk can't tell a name without one from an ordinary word in the files it renames; first rename the package by hand, to a name in the private scope, such as @repo/utils",
          );
          expect(yield* commits).toEqual([]);
        }),
    );

    it.effect("with --dry-run, lists every file it would rename the package in", () =>
      Effect.gen(function* () {
        const { commits, repo } = yield* inMemory({
          files: {
            ...TestRepo.PACKAGES,
            "/repo/.github/workflows/ci.yml": "run: pnpm --filter @repo/foo build\n",
            "/repo/packages/a/README.md": "Uses `@repo/foo`.\n",
            "/repo/packages/b/README.md": "Uses nothing.\n",
          },
        });
        const outcome = yield* run(repo, ["pkg", "make-public", "@repo/foo", "--dry-run"]);
        expect(outcome.code).toBe(0);
        expect(wouldDo(outcome.stdout)).toEqual([
          "  update .github/workflows/ci.yml",
          "  update packages/a/README.md",
          "  update packages/foo/package.json",
          "  create packages/foo/tsconfig.build.json",
          "  run    vp install",
          "  run    vp fmt",
        ]);
        expect(yield* commits).toEqual([]);
      }),
    );

    describe("renames the package in the files git keeps", () => {
      const imports = 'import "@repo/foo";\n';
      const uses = '{ "uses": "@repo/foo" }\n';
      /**
       * Runs it in a Repo of `@repo/foo` and `files`, each by its path from the
       * root, and gives which name each of `files` then has.
       */
      const namesAfter = Effect.fnUntraced(function* (options: {
        readonly files: Readonly<Record<string, string>>;
        readonly gitignore?: string;
      }) {
        const { files, gitignore = "" } = options;
        const all = { ".gitignore": gitignore, "packages/foo/package.json": FOO, ...files };
        const { repo } = yield* inMemory({
          files: {
            ...TestRepo.EMPTY,
            ...Object.fromEntries(
              Object.entries(all).map(([file, text]) => [`${root}/${file}`, text]),
            ),
          },
        });
        expect((yield* run(repo, ["pkg", "make-public", "@repo/foo"])).code).toBe(0);
        const names = yield* Effect.forEach(Object.keys(files), (file) =>
          Effect.map(repo.draft.readFileString(`${root}/${file}`), (text) => [
            file,
            text.includes("@acme/foo") ? "@acme/foo" : "@repo/foo",
          ]),
        );
        return Object.fromEntries(names);
      });

      it.effect("whatever their extension, in dotfiles and dot-folders too", () =>
        Effect.gen(function* () {
          const files = {
            ".config/settings.json": uses,
            ".github/workflows/ci.yml": "run: pnpm --filter @repo/foo build\n",
            "ai-docs/_adrs/0001-foo.md": "# `@repo/foo` is private\n",
            Dockerfile: "RUN pnpm --filter @repo/foo build\n",
            "packages/app/.oxlintrc.json": uses,
            "packages/app/README.md": "Uses `@repo/foo`.\n",
            "packages/app/config.yaml": "uses: '@repo/foo'\n",
            "packages/app/src/App.tsx": imports,
            "packages/app/src/a.cjs": 'require("@repo/foo");\n',
            "packages/app/src/a.js": imports,
            "packages/app/src/a.jsx": imports,
            "packages/app/src/a.mjs": imports,
            "packages/app/src/a.mts": imports,
            "packages/app/src/index.ts": imports,
          };
          expect(yield* namesAfter({ files })).toEqual(
            Object.fromEntries(Object.keys(files).map((file) => [file, "@acme/foo"])),
          );
        }),
      );

      it.effect("and leaves alone those it ignores, and any in a node_modules", () =>
        Effect.gen(function* () {
          const files = {
            "dist/committed.ts": imports,
            "local/notes.json": uses,
            "packages/app/node_modules/x/index.ts": imports,
          };
          expect(yield* namesAfter({ files, gitignore: "/local/\n" })).toEqual({
            // Only what a .gitignore names is build output.
            "dist/committed.ts": "@acme/foo",
            "local/notes.json": "@repo/foo",
            "packages/app/node_modules/x/index.ts": "@repo/foo",
          });
        }),
      );

      it.effect("that are UTF-8, though one holds the character a bad byte is read as", () =>
        Effect.gen(function* () {
          const files = { "packages/app/README.md": "`@repo/foo` turns bad bytes into \uFFFD.\n" };
          expect(yield* namesAfter({ files })).toEqual({ "packages/app/README.md": "@acme/foo" });
        }),
      );

      it.effect("but not in the lockfile the install writes, only in one of a project inside", () =>
        Effect.gen(function* () {
          const lockfile = "'@repo/foo':\n  specifier: workspace:*\n";
          const files = { "pnpm-lock.yaml": lockfile, "examples/app/pnpm-lock.yaml": lockfile };
          expect(yield* namesAfter({ files })).toEqual({
            "pnpm-lock.yaml": "@repo/foo",
            "examples/app/pnpm-lock.yaml": "@acme/foo",
          });
        }),
      );

      it.effect("but not in a skill folder, though a skill the package ships is renamed", () =>
        Effect.gen(function* () {
          const skill = "Use `@repo/foo`.\n";
          const files = {
            ".agents/skills/foo/SKILL.md": skill,
            ".claude/skills/foo/SKILL.md": skill,
            "packages/foo/skills/foo/SKILL.md": skill,
          };
          expect(yield* namesAfter({ files })).toEqual({
            ".agents/skills/foo/SKILL.md": "@repo/foo",
            ".claude/skills/foo/SKILL.md": "@repo/foo",
            "packages/foo/skills/foo/SKILL.md": "@acme/foo",
          });
        }),
      );
    });

    describe("on the real disk", () => {
      const files = {
        "node_modules/.bin/tsrs": "#!/bin/sh\n",
        "node_modules/.bin/effect-tsgo": "#!/bin/sh\n",
        "packages/foo/package.json": FOO,
        "packages/app/src/index.ts": 'import "@repo/foo";\n',
      };
      const command = ["pkg", "make-public", "@repo/foo", "--no-install"];

      it.effect(
        "renames in what git tracks and what isn't added yet, but not what it ignores",
        () =>
          Effect.gen(function* () {
            const { dir, read, run } = yield* repoOnRealDisk({
              ...files,
              ".gitignore": "dist/\n",
              "packages/app/dist/index.ts": files["packages/app/src/index.ts"],
              "packages/app/new.ts": files["packages/app/src/index.ts"],
            });
            yield* gitInit(dir);
            yield* git(dir, "add", "packages/app/src");
            expect((yield* run(command)).code).toBe(0);
            expect(yield* read("packages/app/src/index.ts")).toContain("@acme/foo");
            expect(yield* read("packages/app/new.ts")).toContain("@acme/foo");
            expect(yield* read("packages/app/dist/index.ts")).toContain("@repo/foo");
          }),
      );

      it.effect.each([
        { what: "with a NUL in it", bytes: [0x89, 0x50, 0x4e, 0x47, 0x00] },
        { what: "that isn't UTF-8", bytes: [0x63, 0x61, 0x66, 0xe9] },
      ])("leaves a file $what as it was, though it holds the name", ({ bytes }) =>
        Effect.gen(function* () {
          const { at, dir, fs, read, run } = yield* repoOnRealDisk(files);
          const before = [...bytes, ...new TextEncoder().encode(" @repo/foo\n")];
          yield* fs.writeFile(at("packages/app/data"), new Uint8Array(before));
          yield* gitInit(dir);
          expect((yield* run(command)).code).toBe(0);
          expect([...(yield* fs.readFile(at("packages/app/data")))]).toEqual(before);
          expect(yield* read("packages/app/src/index.ts")).toContain("@acme/foo");
        }),
      );

      it.effect("leaves a file git ignores alone, though a symlink git keeps leads to it", () =>
        Effect.gen(function* () {
          const { at, dir, fs, read, run } = yield* repoOnRealDisk({
            ...files,
            ".gitignore": "/local.md\n",
            "local.md": "`@repo/foo`\n",
          });
          yield* fs.symlink("local.md", at("linked.md"));
          yield* gitInit(dir);
          expect((yield* run(command)).code).toBe(0);
          expect(yield* read("local.md")).toContain("@repo/foo");
        }),
      );

      it.effect(
        "passes over a symlink to a folder, such as .claude/skills, and renames the rest",
        () =>
          Effect.gen(function* () {
            const { at, dir, fs, read, run } = yield* repoOnRealDisk({
              ...files,
              ".agents/skills/foo/SKILL.md": "# Foo\n",
            });
            yield* fs.makeDirectory(at(".claude"));
            yield* fs.symlink("../.agents/skills", at(".claude/skills"));
            yield* gitInit(dir);
            expect((yield* run(command)).code).toBe(0);
            expect(yield* read("packages/app/src/index.ts")).toContain("@acme/foo");
          }),
      );

      it.effect("leaves a git repository inside this one alone", () =>
        Effect.gen(function* () {
          const { at, dir, read, run } = yield* repoOnRealDisk({
            ...files,
            "vendor/README.md": "`@repo/foo`\n",
          });
          yield* gitInit(dir);
          yield* gitInit(at("vendor"));
          expect((yield* run(command)).code).toBe(0);
          expect(yield* read("vendor/README.md")).toContain("@repo/foo");
          expect(yield* read("packages/app/src/index.ts")).toContain("@acme/foo");
        }),
      );

      it.effect("outside a git repository, changes nothing and says that git failed", () =>
        Effect.gen(function* () {
          const { left, read, run } = yield* repoOnRealDisk(files);
          const before = yield* left(".");
          const outcome = yield* run(command);
          expect(outcome.code).toBe(1);
          expect(outcome.stderr).toContain("git ls-files");
          expect(yield* left(".")).toEqual(before);
          for (const [file, text] of Object.entries(files)) {
            expect(yield* read(file)).toBe(text);
          }
        }),
      );
    });

    it.effect("of a package that does not exist, fails listing the private packages", () =>
      Effect.gen(function* () {
        const { repo } = yield* inMemory();
        const outcome = yield* run(repo, ["pkg", "make-public", "nope"]);
        expect(outcome.code).toBe(1);
        expect(outcome.stderr).toContain(
          "ERROR\n  no package in packages/ is named nope. Available: @repo/foo (packages/foo)",
        );
      }),
    );
  });

  describe("a public package's build script", () => {
    const settingsWithTsc = SET_UP[SETTINGS_FILE].replace(
      '"tsCompiler": "tsrs"',
      '"tsCompiler": "tsc"',
    );
    const tscBin = { [`${root}/node_modules/.bin/tsc`]: "#!/bin/sh\n" };
    /** A Repo set to build with tsc, which it has installed; effect-tsgo is on. */
    const usingTsc = Effect.gen(function* () {
      const { manifest, repo } = yield* withSettings(settingsWithTsc, {
        files: { ...TestRepo.PACKAGES, ...tscBin },
      });
      const scriptOf = (dir: string) => Effect.map(manifest(dir), ({ scripts }) => scripts?.build);
      return { repo, scriptOf };
    });

    it.effect("pkg add --visibility public runs the Repo's compiler alone, never effect-tsgo", () =>
      Effect.gen(function* () {
        const { repo, scriptOf } = yield* usingTsc;
        const args = ["pkg", "add", "@acme/widget", "--kind", "library", "--visibility", "public"];
        expect((yield* run(repo, args)).code).toBe(0);
        expect(yield* scriptOf("packages/widget")).toBe(
          "(rm -rf ./dist && tsc -b tsconfig.build.json)",
        );
      }),
    );

    it.effect("pkg make-public runs the Repo's compiler", () =>
      Effect.gen(function* () {
        const { repo, scriptOf } = yield* usingTsc;
        expect((yield* run(repo, ["pkg", "make-public", "@repo/foo"])).code).toBe(0);
        expect(yield* scriptOf("packages/foo")).toBe(
          "(rm -rf ./dist && tsc -b tsconfig.build.json)",
        );
      }),
    );

    it.effect("pkg check reports one that names another compiler, and --fix rewrites it", () =>
      Effect.gen(function* () {
        const { repo, scriptOf } = yield* usingTsc;
        const outcome = yield* run(repo, ["pkg", "check"]);
        expect(outcome.code).toBe(1);
        expect(outcome.stderr).toContain(
          "[packages/a/package.json]: fields don't match repokit's defaults for a public Library",
        );
        expect(yield* scriptOf("packages/a")).toBe(
          "(rm -rf ./dist && tsrs -b tsconfig.build.json)",
        );
        expect((yield* run(repo, ["pkg", "check", "--fix"])).code).toBe(0);
        expect(yield* scriptOf("packages/a")).toBe("(rm -rf ./dist && tsc -b tsconfig.build.json)");
        expect(yield* scriptOf("packages/b")).toBe("(rm -rf ./dist && tsc -b tsconfig.build.json)");
      }),
    );

    describe("with the compiler missing from node_modules/.bin", () => {
      const withoutTsrs = Object.fromEntries(
        Object.entries(TestRepo.PACKAGES).filter(
          ([file]) => file !== `${root}/node_modules/.bin/tsrs`,
        ),
      );
      const refusal =
        "A public Library's build script runs the Repo's compiler, \"tsCompiler\": \"tsrs\" in .rk/settings.json, which isn't in node_modules/.bin: add tsrs to the root's devDependencies and run vp install, or change tsCompiler with rk config --ts-compiler <tsc|tsrs>";

      it.effect.each([
        { args: ["pkg", "add", "@acme/tool", "--kind", "cli", "--visibility", "public", "--link"] },
        { args: ["pkg", "make-public", "@repo/tool"] },
      ])("$args makes a CLI, which Vite+ Pack builds", ({ args }) =>
        Effect.gen(function* () {
          const { repo } = yield* inMemory({
            files: {
              ...withoutTsrs,
              ...(args[1] === "add"
                ? {}
                : TestRepo.privatePackage("tool", {
                    bin: { tool: "./src/bin.ts" },
                    exports: { "./package.json": "./package.json" },
                  })),
            },
          });
          expect((yield* run(repo, args)).code).toBe(0);
        }),
      );

      it.effect.each([
        {
          args: ["pkg", "add", "@acme/widget", "--kind", "library", "--visibility", "public"],
        },
        { args: ["pkg", "make-public", "@repo/foo"] },
      ])("$args fails naming tsCompiler, and writes nothing", ({ args }) =>
        Effect.gen(function* () {
          const { commits, repo } = yield* inMemory({ files: withoutTsrs });
          const outcome = yield* run(repo, args);
          expect(outcome.code).toBe(1);
          expect(outcome.stderr).toContain(refusal);
          expect(yield* commits).toEqual([]);
        }),
      );

      it.effect(
        "pkg add, given a public Library, fails naming tsCompiler before it asks more",
        () =>
          Effect.gen(function* () {
            const { repo } = yield* inMemory({ files: withoutTsrs });
            const args = ["pkg", "add", "--kind", "library", "--visibility", "public"];
            const outcome = yield* run(repo, args);
            expect(outcome.code).toBe(1);
            expect(outcome.stderr).toContain(refusal);
          }),
      );

      it.effect(
        "pkg add fails naming tsCompiler once public is picked, before the name is asked",
        () =>
          Effect.gen(function* () {
            const { repo } = yield* inMemory({ files: withoutTsrs });
            const picked = { terminal: Effect.all([ENTER, DOWN, ENTER]) };
            const outcome = yield* run(repo, ["pkg", "add"], picked);
            expect(outcome.code).toBe(1);
            expect(outcome.stderr).toContain(refusal);
          }),
      );

      it.effect("a private package, whose scripts it leaves alone, is still added", () =>
        Effect.gen(function* () {
          const { repo } = yield* inMemory({ files: withoutTsrs });
          const args = [
            "pkg",
            "add",
            "@repo/widget",
            "--kind",
            "library",
            "--visibility",
            "private",
          ];
          expect((yield* run(repo, args)).code).toBe(0);
        }),
      );
    });
  });

  describe("an app", () => {
    const withApp = (json: object) => ({
      ...TestRepo.PACKAGES,
      [`${root}/apps/web/package.json`]: JSON.stringify({ name: "@repo/web", ...json }),
    });
    const exports = { ".": "./src/index.ts" };

    it.effect("pkg check --fix reports one that isn't private or has exports, and fails", () =>
      Effect.gen(function* () {
        const { manifest, repo } = yield* inMemory({ files: withApp({ exports }) });
        const outcome = yield* run(repo, ["pkg", "check", "--fix"]);
        expect(outcome.code).toBe(1);
        expect(outcome.stderr).toContain("[apps/web/package.json]: an app isn't private");
        expect(outcome.stderr).toContain("[apps/web/package.json]: an app has exports");
        expect(yield* manifest("apps/web")).toEqual({ name: "@repo/web", exports });
      }),
    );

    it.effect("dep add and dep rm change what one depends on", () =>
      Effect.gen(function* () {
        const { manifest, repo } = yield* inMemory({ files: withApp({ private: true }) });
        expect((yield* run(repo, ["dep", "add", "@repo/web", "@acme/a"])).code).toBe(0);
        expect((yield* manifest("apps/web")).dependencies).toEqual({ "@acme/a": "workspace:*" });
        expect(
          (yield* run(repo, ["dep", "rm", "@repo/web", "@acme/a", "--auto-confirm"])).code,
        ).toBe(0);
        expect(yield* manifest("apps/web")).toEqual({ name: "@repo/web", private: true });
      }),
    );

    it.effect("pkg rm never deletes one", () =>
      Effect.gen(function* () {
        const { commits, repo } = yield* inMemory({ files: withApp({ private: true }) });
        const outcome = yield* run(repo, ["pkg", "rm", "@repo/web", "--auto-confirm"]);
        expect(outcome.code).toBe(1);
        expect(outcome.stderr).toContain("no package in packages/ is named @repo/web");
        expect(yield* commits).toEqual([]);
      }),
    );

    it.effect("dep add refuses one as the dependency, saying why, and writes nothing", () =>
      Effect.gen(function* () {
        const { commits, repo } = yield* inMemory({ files: withApp({ private: true, exports }) });
        const outcome = yield* run(repo, ["dep", "add", "@repo/foo", "@repo/web", "--dev"]);
        expect(outcome.code).toBe(1);
        expect(outcome.stderr).toContain(
          "ERROR\n  @repo/web can't be a dependency: it is an app, under apps/, and nothing may depend on one; move what others need into a package under packages/, and name that",
        );
        expect(yield* commits).toEqual([]);
      }),
    );
  });

  describe("pkg check", () => {
    /** Expects `pkg check` to report `finds` as its one problem, and nothing once `--fix` has run. */
    const findsOnceThenFixes = Effect.fnUntraced(function* (
      repo: InMemory,
      finds: ReadonlyArray<string>,
    ) {
      const outcome = yield* run(repo, ["pkg", "check"]);
      expect(outcome.code).toBe(1);
      expect(outcome.stderr).toContain(["ERROR", ...finds].join("\n"));
      expect(problemsIn(outcome.stderr)).toHaveLength(1);
      expect((yield* run(repo, ["pkg", "check", "--fix"])).code).toBe(0);
      expect((yield* run(repo, ["pkg", "check"])).code).toBe(0);
    });

    /** The files of `@acme/c`, a public package as `pkg check` wants it, less its build config. */
    const withoutBuildConfig = (json: object = {}) =>
      Object.fromEntries(
        Object.entries(TestRepo.publicPackage("c", { json })).filter(
          ([file]) => !file.endsWith("tsconfig.build.json"),
        ),
      );
    const BUILD_CONFIG = "/repo/packages/c/tsconfig.build.json";
    /** With a file for `--fix` to create, in `@acme/c`, and one to update, in `@repo/foo`. */
    const toFix = { ...TestRepo.EMPTY, ...withoutBuildConfig(), ...FIXABLE };
    /** `toFix`, with something in `@repo/foo` for a person to decide. */
    const toFixAndDecide = { ...toFix, ...PARTLY_FIXABLE };
    /** With nothing to find. */
    const inOrder = { ...TestRepo.EMPTY, ...TestRepo.privatePackage("foo") };

    it.effect("--fix renames neither of two packages that share a name, and fails", () =>
      Effect.gen(function* () {
        const { commits, manifest, repo } = yield* inMemory({
          files: {
            ...TestRepo.PACKAGES,
            ...TestRepo.privatePackage("one", { name: "@repo/same" }),
            ...TestRepo.privatePackage("two", { name: "@repo/same" }),
          },
        });
        const outcome = yield* run(repo, ["pkg", "check", "--fix"]);
        expect(outcome.code).toBe(1);
        expect(outcome.stderr).toContain(
          "[packages/one/package.json]: shares the name @repo/same with packages/two",
        );
        expect(outcome.stderr).toContain(
          "[packages/two/package.json]: shares the name @repo/same with packages/one",
        );
        expect(yield* commits).toEqual([]);
        expect(yield* manifest("packages/one")).toEqual({ name: "@repo/same", private: true });
      }),
    );

    it.effect(
      "--fix leaves a peers range that doesn't allow the installed version, and fails",
      () =>
        Effect.gen(function* () {
          const workspace = [
            "catalogs:",
            "  effect:",
            "    effect: 4.3.0",
            "  peers:",
            "    effect: ~4.2.1",
            "",
          ].join("\n");
          const file = "/repo/pnpm-workspace.yaml";
          const { commits, repo } = yield* inMemory({
            files: { ...TestRepo.PACKAGES, [file]: workspace },
          });
          const outcome = yield* run(repo, ["pkg", "check", "--fix"]);
          expect(outcome.code).toBe(1);
          expect(outcome.stderr).toContain(
            "[pnpm-workspace.yaml]: the peers catalog has effect at ~4.2.1, which doesn't allow 4.3.0",
          );
          expect(yield* commits).toEqual([]);
          expect(yield* repo.draft.readFileString(file)).toBe(workspace);
        }),
    );

    it.effect("fails on a manifest with a malformed publishConfig, naming the file and field", () =>
      Effect.gen(function* () {
        const { repo } = yield* inMemory({
          files: {
            ...TestRepo.PACKAGES,
            ...TestRepo.privatePackage("foo", { publishConfig: "x" }),
          },
        });
        const outcome = yield* run(repo, ["pkg", "check"]);
        expect(outcome.code).toBe(1);
        expect(outcome.stderr).toContain("packages/foo/package.json is not a valid manifest");
        expect(outcome.stderr).toContain('at ["publishConfig"]');
      }),
    );

    it.effect("fails on catalogs pnpm couldn't read, naming the file", () =>
      Effect.gen(function* () {
        const { repo } = yield* inMemory({
          files: { ...TestRepo.PACKAGES, "/repo/pnpm-workspace.yaml": "catalogs: 1\n" },
        });
        const outcome = yield* run(repo, ["pkg", "check"]);
        expect(outcome.code).toBe(1);
        expect(outcome.stderr).toContain("pnpm-workspace.yaml can't be read as a workspace file");
      }),
    );

    it.effect("finding nothing exits 0, saying what holds", () =>
      Effect.gen(function* () {
        const { repo } = yield* inMemory({ files: inOrder });
        const pass = "[pass] 1 package is set up correctly in package.json and tsconfig.build.json";
        for (const flags of [[], ["--fix"]]) {
          const outcome = yield* run(repo, ["pkg", "check", ...flags]);
          expect(outcome.code).toBe(0);
          expect(outcome.stdout).toBe(pass);
        }
      }),
    );

    it.effect("finding nothing, --json gives the Result alone", () =>
      Effect.gen(function* () {
        const { repo } = yield* inMemory({ files: inOrder });
        const outcome = yield* run(repo, ["pkg", "check", "--json"]);
        expect(outcome.code).toBe(0);
        expect(JSON.parse(outcome.stdout)).toEqual({
          dryRun: true,
          changes: [],
          runs: [],
          userRuns: [],
        });
      }),
    );

    it.effect("fails listing every Finding and the command that fixes them, writing nothing", () =>
      Effect.gen(function* () {
        const { exists, repo } = yield* inMemory({ files: toFixAndDecide });
        const outcome = yield* run(repo, ["pkg", "check"]);
        expect(outcome.code).toBe(1);
        expect(outcome.stdout).toBe("");
        const [, error = ""] = outcome.stderr.split("ERROR\n");
        // Those `--fix` fixes come first, though the check finds the decision before the second.
        expect(error.trimEnd().split("\n")).toEqual([
          expect.stringMatching(/^ {2}\[packages\/c\/tsconfig\.build\.json\]: /),
          "    --fix creates it",
          expect.stringMatching(/^ {2}\[packages\/foo\/package\.json\]: .*#src/),
          expect.stringMatching(/^ {4}imports /),
          expect.stringMatching(/^ {2}\[packages\/foo\/package\.json\]: .*publishConfig/),
          expect.stringMatching(/^ {4}\S/),
          "  rk pkg check: 3 problems found, 2 fixable with rk pkg check --fix",
        ]);
        expect(yield* exists(BUILD_CONFIG)).toBe(false);
        expect(yield* repo.draft.readFileString(FOO_MANIFEST)).toBe(toFixAndDecide[FOO_MANIFEST]);
      }),
    );

    const EXPORTS = { "./package.json": "./package.json", ".": "./src/index.ts" };
    const IMPORTS = { "#src/*": "./src/*.ts" };

    it.effect.each([
      {
        rule: "blocked internals",
        files: TestRepo.privatePackage("foo", {
          exports: { ...EXPORTS, "./*": "./src/*.ts" },
          imports: IMPORTS,
        }),
        finds: [
          '  [packages/foo/package.json]: exports "./*" opens internal modules',
          '    exports["./internal/*"] is missing; it should be null',
        ],
      },
      {
        rule: "source imports",
        files: TestRepo.privatePackage("foo", { exports: EXPORTS }),
        finds: [
          "  [packages/foo/package.json]: tests can't import its modules as #src/*",
          '    imports is missing; it should be {"#src/*":"./src/*.ts"}',
        ],
      },
      {
        rule: "missing build config, whose references are no Finding of their own",
        files: withoutBuildConfig({ dependencies: { "@acme/a": "workspace:*" } }),
        finds: [
          "  [packages/c/tsconfig.build.json]: public package has no build config",
          "    --fix creates it",
        ],
      },
      {
        rule: "build references",
        files: TestRepo.publicPackage("c", {
          json: { dependencies: { "@acme/a": "workspace:*" } },
        }),
        finds: [
          "  [packages/c/tsconfig.build.json]: build references don't match its dependencies",
          '    references is missing {"path":"../a/tsconfig.build.json"}',
        ],
      },
    ])("gives one Finding for the rule: $rule", ({ files, finds }) =>
      Effect.gen(function* () {
        const { repo } = yield* inMemory({ files: { ...TestRepo.PACKAGES, ...files } });
        const outcome = yield* run(repo, ["pkg", "check"]);
        expect(outcome.code).toBe(1);
        expect(outcome.stderr).toContain(["ERROR", ...finds].join("\n"));
        expect(problemsIn(outcome.stderr)).toHaveLength(1);
      }),
    );

    describe("a source folder's internal/", () => {
      const file = (at: string) => ({ [`/repo/packages/foo/src/${at}`]: "" });
      const OPEN = { ...EXPORTS, "./*": "./src/*.ts" };
      const ROOT_BLOCKED = { ...OPEN, "./internal/*": null, "./index": null };
      const FOLDERS = {
        ...file("Draft.ts"),
        ...file("internal/json.ts"),
        ...file("http/Client.ts"),
        ...file("http/internal/parser.ts"),
        ...file("cli/ui/internal/deep/spacing.ts"),
      };

      it.effect("is a Finding when ./* opens it, naming each entry to add", () =>
        Effect.gen(function* () {
          const { repo } = yield* inMemory({
            files: {
              ...TestRepo.PACKAGES,
              ...TestRepo.privatePackage("foo", { exports: ROOT_BLOCKED, imports: IMPORTS }),
              ...FOLDERS,
            },
          });
          const outcome = yield* run(repo, ["pkg", "check"]);
          expect(outcome.code).toBe(1);
          expect(outcome.stderr).toContain(
            [
              '    exports["./cli/ui/internal/*"] is missing; it should be null',
              '    exports["./http/internal/*"] is missing; it should be null',
            ].join("\n"),
          );
          expect(problemsIn(outcome.stderr)).toHaveLength(1);
        }),
      );

      const FOLDERS_BLOCKED = [
        ["./internal/*", null],
        ["./cli/ui/internal/*", null],
        ["./http/internal/*", null],
      ];

      it.effect.each([
        {
          exports: "the root's blocked, after it",
          before: ROOT_BLOCKED,
          after: [...Object.entries(OPEN), ...FOLDERS_BLOCKED, ["./index", null]],
        },
        {
          exports: "none blocked, after ./*",
          before: { ...OPEN, "./index": null },
          after: [...Object.entries(OPEN), ...FOLDERS_BLOCKED, ["./index", null]],
        },
        {
          exports: "one opened by name, which it closes",
          before: { ...ROOT_BLOCKED, "./http/internal/*": "./src/http/internal/*.ts" },
          after: [...Object.entries(OPEN), ...FOLDERS_BLOCKED, ["./index", null]],
        },
        {
          exports: "the root's opened by name, which it closes",
          before: { ...OPEN, "./internal/*": "./src/internal/*.ts", "./index": null },
          after: [...Object.entries(OPEN), ...FOLDERS_BLOCKED, ["./index", null]],
        },
        {
          exports: "one blocked already, which stays where it is",
          before: { "./http/internal/*": null, ...ROOT_BLOCKED },
          after: [
            ["./http/internal/*", null],
            ...Object.entries(OPEN),
            ["./internal/*", null],
            ["./cli/ui/internal/*", null],
            ["./index", null],
          ],
        },
      ])("is blocked by --fix, keeping every other key in place: $exports", ({ before, after }) =>
        Effect.gen(function* () {
          const { repo, manifest } = yield* inMemory({
            files: {
              ...TestRepo.PACKAGES,
              ...TestRepo.privatePackage("foo", { exports: before, imports: IMPORTS }),
              ...FOLDERS,
            },
          });
          expect((yield* run(repo, ["pkg", "check", "--fix"])).code).toBe(0);
          // As entries, since their order is part of what is kept.
          expect(Object.entries((yield* manifest("packages/foo")).exports)).toEqual(after);
          expect((yield* run(repo, ["pkg", "check"])).code).toBe(0);
        }),
      );

      it.effect("is left alone when exports name each module", () =>
        Effect.gen(function* () {
          const exports = { ...EXPORTS, "./http/Client": "./src/http/Client.ts" };
          const { repo } = yield* inMemory({
            files: {
              ...TestRepo.PACKAGES,
              ...TestRepo.privatePackage("foo", { exports, imports: IMPORTS }),
              ...FOLDERS,
            },
          });
          expect((yield* run(repo, ["pkg", "check"])).code).toBe(0);
        }),
      );

      it.effect("is blocked in a public Library too, whose exports lead to its build", () =>
        Effect.gen(function* () {
          const exports = { ...EXPORTS, ".": "./dist/index.js", "./*": "./dist/*.js" };
          const { repo, manifest } = yield* inMemory({
            files: {
              ...TestRepo.PACKAGES,
              ...TestRepo.publicPackage("c", { json: { exports } }),
              "/repo/packages/c/src/http/internal/parser.ts": "",
            },
          });
          expect((yield* run(repo, ["pkg", "check", "--fix"])).code).toBe(0);
          expect((yield* manifest("packages/c")).exports).toEqual({
            ...exports,
            "./internal/*": null,
            "./http/internal/*": null,
          });
        }),
      );
    });

    it.effect("gives a public package's exports a Finding for each rule they break, in order", () =>
      Effect.gen(function* () {
        const exports = { ...EXPORTS, "./*": "./src/*.ts" };
        const json = { exports, imports: {}, publishConfig: { access: "public", exports: {} } };
        const { repo } = yield* inMemory({
          files: { ...TestRepo.PACKAGES, ...TestRepo.publicPackage("c", { json }) },
        });
        const outcome = yield* run(repo, ["pkg", "check"]);
        expect(outcome.code).toBe(1);
        const problems = outcome.stderr.split("\n").filter((line) => line.startsWith("  ["));
        expect(problems).toEqual([
          '  [packages/c/package.json]: exports "./*" opens internal modules',
          "  [packages/c/package.json]: exports lead to src/, not to the build in dist/",
          "  [packages/c/package.json]: publishConfig swaps what a Library runs, which runs here as on npm",
          "  [packages/c/package.json]: tests can't import its modules as #src/*",
        ]);
      }),
    );

    describe("a package's kind", () => {
      const BIN = { c: "./src/bin.ts" };
      const MANIFEST_ONLY = { "./package.json": "./package.json" };
      /** Public `@acme/c` with a bin and `exports`, a Library's fields otherwise as `pkg check` wants them. */
      const withBin = (exports: object) =>
        TestRepo.publicPackage("c", { json: { bin: BIN, exports } });

      it.effect(
        "is a Finding for a person when it has a bin and a . export, which --fix leaves",
        () =>
          Effect.gen(function* () {
            const files = {
              ...TestRepo.PACKAGES,
              ...withBin({ ...MANIFEST_ONLY, ".": "./dist/index.js" }),
            };
            const { repo, manifest, commits } = yield* inMemory({ files });
            const before = yield* manifest("packages/c");
            const finding = [
              "  [packages/c/package.json]: has a bin (c) and exports more than ./package.json (.), but a package is a CLI or a Library",
              "    split it into a Library and a CLI that depends on it",
            ].join("\n");
            const outcome = yield* run(repo, ["pkg", "check"]);
            expect(outcome.code).toBe(1);
            expect(outcome.stderr).toContain(finding);
            expect(problemsIn(outcome.stderr)).toHaveLength(1);
            expect((yield* run(repo, ["pkg", "check", "--fix"])).code).toBe(1);
            expect(yield* manifest("packages/c")).toEqual(before);
            expect(yield* commits).toEqual([]);
          }),
      );

      it.effect.each([
        {
          shape: "conditions, which are .",
          json: { bin: BIN, exports: { import: "./src/index.ts" }, imports: IMPORTS },
          problem: "has a bin (c) and exports more than ./package.json (.)",
        },
        {
          shape: "exports that are null, which is none",
          json: { bin: BIN, exports: null },
          problem: "has a bin (c) and no exports, so every file can be imported",
        },
        {
          shape: "no exports, under a lone bin in a package with no name",
          json: { name: null, bin: "./src/bin.ts" },
          problem: "has a bin and no exports, so every file can be imported",
        },
        {
          shape: "no exports, under a lone bin named for the package",
          json: { bin: "./src/bin.ts" },
          problem: "has a bin (foo) and no exports, so every file can be imported",
        },
      ])("is a Finding for a bin beside $shape", ({ json, problem }) =>
        Effect.gen(function* () {
          const { repo } = yield* inMemory({
            files: { ...TestRepo.PACKAGES, ...TestRepo.privatePackage("foo", json) },
          });
          const outcome = yield* run(repo, ["pkg", "check"]);
          expect(outcome.code).toBe(1);
          expect(outcome.stderr).toContain(
            [
              `  [packages/foo/package.json]: ${problem}, but a package is a CLI or a Library`,
              "    split it into a Library and a CLI that depends on it",
            ].join("\n"),
          );
          expect(problemsIn(outcome.stderr)).toHaveLength(1);
        }),
      );

      it.effect.each([
        { exported: "only ./package.json", exports: MANIFEST_ONLY },
        { exported: "nothing at all", exports: {} },
        { exported: "a blocked entry", exports: { ...MANIFEST_ONLY, "./internal/*": null } },
      ])("is a CLI with a bin and $exported exported, and no Finding", ({ exports }) =>
        Effect.gen(function* () {
          const { repo } = yield* inMemory({
            files: {
              ...TestRepo.PACKAGES,
              ...TestRepo.publicCli("c"),
              ...TestRepo.privatePackage("foo", { bin: BIN, exports, imports: IMPORTS }),
            },
          });
          const { code, stderr } = yield* run(repo, ["pkg", "check"]);
          expect(stderr).toBe("");
          expect(code).toBe(0);
        }),
      );
    });

    describe("a public CLI", () => {
      /** The Repo with public CLI `@acme/c`, its files as `pkg check` wants them but for `files`. */
      const withCli = (files: Readonly<Record<string, string>>) =>
        inMemory({
          files: {
            ...TestRepo.PACKAGES,
            ...TestRepo.publicCli("c"),
            ...files,
          },
        });
      /** `@acme/c`'s manifest with `json` over what `pkg check` wants. */
      const cliManifest = (json: object) =>
        TestRepo.publicCli("c", json)["/repo/packages/c/package.json"] ?? "";
      const CLI_MANIFEST = "/repo/packages/c/package.json";

      it.effect("as pkg check wants it, gives no Finding", () =>
        Effect.gen(function* () {
          const { repo } = yield* withCli({});
          const { code, stderr } = yield* run(repo, ["pkg", "check"]);
          expect(stderr).toBe("");
          expect(code).toBe(0);
        }),
      );

      it.effect.each([
        {
          rule: "bin",
          json: { bin: { c: "./src/bin.ts" } },
          finds: [
            "  [packages/c/package.json]: bin doesn't run the CLI's stub in bin/",
            '    bin.c is "./src/bin.ts"; it should be "./bin/bin.mjs"',
          ],
          fixed: { bin: { c: "./bin/bin.mjs" } },
        },
        {
          rule: "bin, a lone file",
          json: { bin: "./src/bin.ts" },
          finds: [
            "  [packages/c/package.json]: bin doesn't run the CLI's stub in bin/",
            '    bin is "./src/bin.ts"; it should be "./bin/bin.mjs"',
          ],
          fixed: { bin: "./bin/bin.mjs" },
        },
        {
          rule: "bin, a lone file in a package with no name",
          json: { name: null, bin: "./src/bin.ts" },
          finds: [
            "  [packages/c/package.json]: bin doesn't run the CLI's stub in bin/",
            '    bin is "./src/bin.ts"; it should be "./bin/bin.mjs"',
          ],
          fixed: { bin: "./bin/bin.mjs" },
        },
        {
          rule: "bin, with no command in it",
          json: { bin: {} },
          finds: ["  [packages/c/package.json]: bin doesn't run the CLI's stub in bin/"],
          fixed: { bin: "./bin/bin.mjs" },
        },
        {
          rule: "exports",
          json: { exports: { "./package.json": "./src/package.json" } },
          finds: [
            "  [packages/c/package.json]: exports don't lead ./package.json to the manifest, all a CLI exports",
            '    exports["./package.json"] is "./src/package.json"; it should be "./package.json"',
          ],
          fixed: { exports: { "./package.json": "./package.json" } },
        },
        {
          rule: "runtime dependencies",
          json: {
            dependencies: { effect: "catalog:effect" },
            devDependencies: { "@camocado/clikit": "^0.0.0", "@effect/vitest": "catalog:effect" },
          },
          finds: [
            "  [packages/c/package.json]: a CLI has runtime dependencies, which its bundle holds instead",
            '    devDependencies.effect is missing; it should be "catalog:effect"',
            "    dependencies shouldn't be there",
          ],
          fixed: {
            devDependencies: {
              "@camocado/clikit": "^0.0.0",
              "@effect/vitest": "catalog:effect",
              effect: "catalog:effect",
            },
          },
        },
        {
          rule: "CliKit",
          json: { devDependencies: { "@effect/vitest": "catalog:effect" } },
          finds: [
            "  [packages/c/package.json]: a CLI doesn't list @camocado/clikit, whose Pack options its Vite config builds with",
          ],
          // The version of the CliKit rk is built on, as no package of the Repo is CliKit.
          fixed: {
            devDependencies: { "@camocado/clikit": "^0.0.0", "@effect/vitest": "catalog:effect" },
          },
        },
        {
          rule: "build script",
          json: { scripts: { build: "tsrs -b tsconfig.build.json", test: "vp test" } },
          finds: [
            "  [packages/c/package.json]: build or dev script doesn't run Vite+ Pack",
            '    scripts.build is "tsrs -b tsconfig.build.json"; it should be "vp pack"',
          ],
          fixed: {
            scripts: { build: "vp pack", dev: "vp pack --watch --no-clean", test: "vp test" },
          },
        },
        {
          rule: "files",
          json: { files: ["src/**/*.ts", "dist/**/*.js", "dist/**/*.d.ts", "ai-docs/"] },
          finds: [
            "  [packages/c/package.json]: files don't hold the stub, the bundle, its map, src/ and its third-party notices",
          ],
          fixed: {
            files: [
              "src/**/*.ts",
              "ai-docs/",
              "bin/bin.mjs",
              "dist/bin.mjs",
              "dist/bin.mjs.map",
              "THIRD_PARTY_NOTICES.md",
            ],
          },
        },
        {
          rule: "files without the third-party notices",
          json: { files: ["bin/bin.mjs", "dist/bin.mjs", "dist/bin.mjs.map", "src/**/*.ts"] },
          finds: [
            "  [packages/c/package.json]: files don't hold the stub, the bundle, its map, src/ and its third-party notices",
          ],
          fixed: {
            files: [
              "bin/bin.mjs",
              "dist/bin.mjs",
              "dist/bin.mjs.map",
              "src/**/*.ts",
              "THIRD_PARTY_NOTICES.md",
            ],
          },
        },
        {
          rule: "publish fields",
          json: {
            publishConfig: {
              access: "public",
              bin: { c: "./dist/bin.js" },
              exports: { "./package.json": "./package.json" },
              imports: {},
            },
          },
          finds: [
            "  [packages/c/package.json]: publishConfig swaps what a CLI runs, or misses repokit's defaults",
          ],
          fixed: { publishConfig: { access: "public" } },
        },
      ])("gives one Finding for the rule: $rule, which --fix fixes", ({ json, finds, fixed }) =>
        Effect.gen(function* () {
          const { repo, manifest } = yield* withCli({ [CLI_MANIFEST]: cliManifest(json) });
          yield* findsOnceThenFixes(repo, finds);
          expect(yield* manifest("packages/c")).toMatchObject(fixed);
        }),
      );

      it.effect.each([
        { of: "a lone bin that runs the stub", json: { bin: "./bin/bin.mjs" } },
        { of: "a command with a scope", json: { bin: { "@acme/c": "./bin/bin.mjs" } } },
        { of: "null dependencies", json: { dependencies: null } },
        { of: "empty dependencies", json: { dependencies: {} } },
      ])("has no Finding for $of", ({ json }) =>
        Effect.gen(function* () {
          const { repo } = yield* withCli({ [CLI_MANIFEST]: cliManifest(json) });
          const { code, stderr } = yield* run(repo, ["pkg", "check"]);
          expect(stderr).toBe("");
          expect(code).toBe(0);
        }),
      );

      const STUB = "/repo/packages/c/bin/bin.mjs";

      it.effect("reports a stub that isn't the one rk writes, and --fix rewrites it", () =>
        Effect.gen(function* () {
          const text = TestRepo.buildTemplate("bin.mjs");
          const { repo } = yield* withCli({ [STUB]: `${text}// changed\n` });
          const outcome = yield* run(repo, ["pkg", "check"]);
          expect(outcome.code).toBe(1);
          expect(outcome.stderr).toContain(
            "  [packages/c/bin/bin.mjs]: the stub isn't the one rk writes\n    --fix rewrites it",
          );
          expect((yield* run(repo, ["pkg", "check", "--fix"])).code).toBe(0);
          expect(yield* repo.draft.readFileString(STUB)).toBe(text);
        }),
      );

      it.effect("reports a missing stub, and --fix creates it", () =>
        Effect.gen(function* () {
          const { [STUB]: _gone, ...rest } = { ...TestRepo.PACKAGES, ...TestRepo.publicCli("c") };
          const { repo } = yield* inMemory({ files: rest });
          const outcome = yield* run(repo, ["pkg", "check"]);
          expect(outcome.code).toBe(1);
          expect(outcome.stderr).toContain(
            "  [packages/c/bin/bin.mjs]: a CLI has no stub for its bins to run\n    --fix creates it",
          );
          expect((yield* run(repo, ["pkg", "check", "--fix"])).code).toBe(0);
          expect(yield* repo.draft.readFileString(STUB)).toBe(TestRepo.buildTemplate("bin.mjs"));
        }),
      );

      it.effect(
        "a nested CLI gets one stub for all its bins and a Vite config on CliKit's Pack options",
        () =>
          Effect.gen(function* () {
            const dir = "/repo/packages/tools/c";
            const { repo, exists } = yield* inMemory({
              files: {
                ...TestRepo.PACKAGES,
                [`${dir}/package.json`]: cliManifest({
                  bin: { c: "./src/bin.ts", cc: "./src/bin.ts" },
                }),
              },
              patterns: ["packages/*", "packages/tools/*"],
            });
            expect((yield* run(repo, ["pkg", "check", "--fix"])).code).toBe(0);
            expect(yield* repo.draft.readDirectory(`${dir}/bin`)).toEqual(["bin.mjs"]);
            const config = yield* repo.draft.readFileString(`${dir}/vite.config.ts`);
            expect(config).toBe(TestRepo.buildTemplate("vite.config.ts"));
            expect(config).toContain('from "@camocado/clikit/pack/Pack"');
            expect(yield* exists(`${dir}/rk.pack.ts`)).toBe(false);
          }),
      );

      it.effect("keeps its own Vite config as it is, under any name Vite reads", () =>
        Effect.gen(function* () {
          const dir = "/repo/packages/c";
          const own = "export default { test: { name: 'own' } };\n";
          const { [`${dir}/vite.config.ts`]: _generated, ...cli } = TestRepo.publicCli("c");
          const { repo, exists } = yield* inMemory({
            files: { ...TestRepo.PACKAGES, ...cli, [`${dir}/vite.config.mjs`]: own },
          });
          expect((yield* run(repo, ["pkg", "check", "--fix"])).code).toBe(0);
          expect(yield* repo.draft.readFileString(`${dir}/vite.config.mjs`)).toBe(own);
          expect(yield* exists(`${dir}/vite.config.ts`)).toBe(false);
        }),
      );

      it.effect("is told to delete a build config, which --fix leaves", () =>
        Effect.gen(function* () {
          const { repo } = yield* withCli({
            "/repo/packages/c/tsconfig.build.json": JSON.stringify({ references: [] }),
          });
          const outcome = yield* run(repo, ["pkg", "check", "--fix"]);
          expect(outcome.code).toBe(1);
          expect(outcome.stderr).toContain(
            [
              "  [packages/c/tsconfig.build.json]: a CLI has a compiler build config, which Pack doesn't read",
              "    delete it",
            ].join("\n"),
          );
        }),
      );

      it.effect("lists the Repo's own CliKit when CliKit is a package of the Repo", () =>
        Effect.gen(function* () {
          const { repo, manifest } = yield* withCli({
            [CLI_MANIFEST]: cliManifest({ devDependencies: {} }),
            ...TestRepo.privatePackage("clikit", { name: "@camocado/clikit" }),
          });
          yield* run(repo, ["pkg", "check", "--fix"]);
          expect(yield* manifest("packages/c")).toMatchObject({
            devDependencies: { "@camocado/clikit": "workspace:*" },
          });
        }),
      );

      // Checked on pnpm 12.18: after each of the first three, a frozen install refuses the lockfile
      // or the command still runs the old file, until an install.
      it.effect.each([
        {
          fixes: "a missing CliKit",
          json: { devDependencies: {} },
          runs: ["vp install", "vp fmt"],
        },
        {
          fixes: "a dependency listed at run time",
          json: { dependencies: { "@camocado/clikit": "^0.0.0" }, devDependencies: {} },
          runs: ["vp install", "vp fmt"],
        },
        {
          fixes: "a bin that runs its source",
          json: { bin: { c: "./src/bin.ts" } },
          runs: ["vp install", "vp fmt"],
        },
        { fixes: "its build script", json: { scripts: {} }, runs: ["vp fmt"] },
      ])("--fix of $fixes runs $runs", ({ json, runs }) =>
        Effect.gen(function* () {
          const { commits, manifest, repo } = yield* withCli({ [CLI_MANIFEST]: cliManifest(json) });
          expect((yield* run(repo, ["pkg", "check", "--fix"])).code).toBe(0);
          expect(yield* commits).toMatchObject([{ runs }]);
          expect(yield* manifest("packages/c")).toMatchObject({
            devDependencies: { "@camocado/clikit": "^0.0.0" },
          });
        }),
      );

      it.effect("may depend on a private package, which it bundles, where a Library may not", () =>
        Effect.gen(function* () {
          const { repo } = yield* withCli({
            [CLI_MANIFEST]: cliManifest({
              devDependencies: { "@camocado/clikit": "^0.0.0", "@repo/foo": "workspace:*" },
            }),
            ...TestRepo.publicPackage("b", {
              json: { dependencies: { "@repo/foo": "workspace:*" } },
            }),
          });
          const outcome = yield* run(repo, ["pkg", "check"]);
          expect(outcome.code).toBe(1);
          const problems = outcome.stderr.split("\n").filter((line) => line.startsWith("  ["));
          expect(problems).toEqual([
            "  [packages/b/package.json]: depends on private package @repo/foo",
          ]);
          expect(outcome.stderr).toContain(
            "depends on private package @repo/foo\n    make @repo/foo public, or drop the dependency",
          );
        }),
      );
    });

    describe("a public package's license", () => {
      const ROOT_LICENSE = "MIT License\n\nCopyright (c) 2026 Acme\n";
      /** The Repo with public Library `@acme/c`, its root licensed MIT, and `files` over it. */
      const withLicensedRoot = (files: Readonly<Record<string, string>>) =>
        inMemory({
          files: {
            ...TestRepo.PACKAGES,
            ...TestRepo.publicPackage("c"),
            "/repo/package.json": JSON.stringify({
              name: "monorepo",
              private: true,
              license: "MIT",
            }),
            "/repo/LICENSE": ROOT_LICENSE,
            ...files,
          },
        });

      it.effect("is the root's LICENSE and license field, which --fix copies in", () =>
        Effect.gen(function* () {
          const { repo, manifest } = yield* withLicensedRoot({
            "/repo/packages/c/LICENSE": "ISC License\n",
          });
          const outcome = yield* run(repo, ["pkg", "check"]);
          expect(outcome.code).toBe(1);
          const found = outcome.stderr;
          expect(found).toContain("[packages/c/LICENSE]: the LICENSE isn't the Repo root's");
          expect(found).toContain("[packages/a/LICENSE]: a public package has no LICENSE");
          expect(found).toContain(
            "[packages/c/package.json]: the license field isn't the Repo root's",
          );
          expect((yield* run(repo, ["pkg", "check", "--fix"])).code).toBe(0);
          expect(yield* repo.draft.readFileString("/repo/packages/c/LICENSE")).toBe(ROOT_LICENSE);
          expect((yield* manifest("packages/c")).license).toBe("MIT");
          expect((yield* run(repo, ["pkg", "check"])).code).toBe(0);
        }),
      );

      it.effect("isn't asked of a private package", () =>
        Effect.gen(function* () {
          const { repo } = yield* withLicensedRoot({});
          const { stderr } = yield* run(repo, ["pkg", "check"]);
          expect(stderr).not.toContain("packages/foo/");
        }),
      );

      it.effect("isn't asked for when the root has no LICENSE or license field", () =>
        Effect.gen(function* () {
          const { repo } = yield* inMemory({
            files: { ...TestRepo.PACKAGES, ...TestRepo.publicPackage("c") },
          });
          expect((yield* run(repo, ["pkg", "check"])).code).toBe(0);
        }),
      );
    });

    describe("a public package with an ai-docs/ entry in files", () => {
      it.effect.each([
        { kind: "Library", files: TestRepo.publicPackage("c") },
        { kind: "CLI", files: TestRepo.publicCli("c") },
      ])("keeps it, and passes: a $kind", ({ files }) =>
        Effect.gen(function* () {
          const manifest = "/repo/packages/c/package.json";
          const json = JSON.parse(files[manifest] ?? "");
          const own = JSON.stringify({ ...json, files: [...json.files, "ai-docs/"] });
          const { commits, repo } = yield* inMemory({
            files: { ...TestRepo.PACKAGES, ...files, [manifest]: own },
          });
          const outcome = yield* run(repo, ["pkg", "check", "--fix"]);
          expect({ code: outcome.code, stderr: outcome.stderr }).toEqual({ code: 0, stderr: "" });
          expect(yield* commits).toEqual([]);
        }),
      );
    });

    describe("a public Library", () => {
      const MANIFEST = "/repo/packages/c/package.json";
      const BUILD_CONFIG = "/repo/packages/c/tsconfig.build.json";
      /** The Repo with public Library `@acme/c`, its files as `pkg check` wants them but for `files`. */
      const withLibrary = (files: Readonly<Record<string, string>>) =>
        inMemory({ files: { ...TestRepo.PACKAGES, ...TestRepo.publicPackage("c"), ...files } });
      /** `@acme/c`'s manifest with `json` over what `pkg check` wants. */
      const libraryManifest = (json: object) =>
        TestRepo.publicPackage("c", { json })[MANIFEST] ?? "";
      const DIST_EXPORTS = { "./package.json": "./package.json", ".": "./dist/index.js" };

      it.effect("migrates a declaration-only Library to compiler emit", () =>
        Effect.gen(function* () {
          const { repo, manifest } = yield* withLibrary({
            [BUILD_CONFIG]: JSON.stringify({
              compilerOptions: {
                declaration: true,
                declarationMap: false,
                emitDeclarationOnly: true,
                stripInternal: false,
                tsBuildInfoFile: "build.tsbuildinfo",
              },
              references: [],
            }),
          });
          expect((yield* run(repo, ["pkg", "check", "--fix"])).code).toBe(0);
          expect((yield* manifest("packages/c")).scripts).toEqual({
            build: "(rm -rf ./dist && tsrs -b tsconfig.build.json)",
            dev: "tsrs -b tsconfig.build.json --watch",
          });
          expect(JSON.parse(yield* repo.draft.readFileString(BUILD_CONFIG))).toEqual({
            compilerOptions: TestRepo.libraryCompilerOptions,
            references: [],
          });
        }),
      );

      it.effect("as pkg check wants it, gives no Finding", () =>
        Effect.gen(function* () {
          const { repo } = yield* withLibrary({});
          const { code, stderr } = yield* run(repo, ["pkg", "check"]);
          expect(stderr).toBe("");
          expect(code).toBe(0);
        }),
      );

      it.effect.each([
        {
          rule: "exports into src/",
          files: {
            [MANIFEST]: libraryManifest({
              exports: { "./package.json": "./package.json", ".": "./src/index.ts" },
            }),
          },
          finds: [
            "  [packages/c/package.json]: exports lead to src/, not to the build in dist/",
            '    exports["."] is "./src/index.ts"; it should be "./dist/index.js"',
          ],
        },
        {
          rule: "a blocked ./package.json",
          files: {
            [MANIFEST]: libraryManifest({ exports: { ...DIST_EXPORTS, "./package.json": null } }),
          },
          finds: [
            "  [packages/c/package.json]: fields don't match repokit's defaults for a public Library",
            '    exports["./package.json"] is null; it should be "./package.json"',
          ],
        },
        {
          rule: "a ./package.json that isn't the manifest",
          files: {
            [MANIFEST]: libraryManifest({
              exports: { ...DIST_EXPORTS, "./package.json": "./src/package.json" },
            }),
          },
          finds: [
            "  [packages/c/package.json]: fields don't match repokit's defaults for a public Library",
            '    exports["./package.json"] is "./src/package.json"; it should be "./package.json"',
          ],
        },
        {
          rule: "a publishConfig swap",
          files: {
            [MANIFEST]: libraryManifest({
              publishConfig: { access: "public", exports: DIST_EXPORTS, imports: {} },
            }),
          },
          finds: [
            "  [packages/c/package.json]: publishConfig swaps what a Library runs, which runs here as on npm",
          ],
        },
        {
          rule: "the build script",
          files: {
            [MANIFEST]: libraryManifest({
              scripts: {
                build: "tsrs -b tsconfig.build.json",
                dev: "tsrs -b tsconfig.build.json --watch",
              },
            }),
          },
          finds: [
            "  [packages/c/package.json]: fields don't match repokit's defaults for a public Library",
            '    scripts.build is "tsrs -b tsconfig.build.json"; it should be "(rm -rf ./dist && tsrs -b tsconfig.build.json)"',
          ],
        },
        {
          rule: "files without its declaration maps",
          files: {
            [MANIFEST]: libraryManifest({
              files: ["src/**/*.ts", "dist/**/*.js", "dist/**/*.js.map", "dist/**/*.d.ts"],
            }),
          },
          finds: [
            "  [packages/c/package.json]: fields don't match repokit's defaults for a public Library",
            '    files is missing "dist/**/*.d.ts.map"',
          ],
        },
        {
          rule: "a declaration-only build config",
          files: {
            [BUILD_CONFIG]: JSON.stringify({
              compilerOptions: { declaration: true, emitDeclarationOnly: true },
              references: [],
            }),
          },
          finds: [
            "  [packages/c/tsconfig.build.json]: build config doesn't emit JavaScript with external source maps",
          ],
        },
      ])("gives one Finding for the rule: $rule, which --fix fixes", ({ files, finds }) =>
        Effect.gen(function* () {
          const { repo } = yield* withLibrary(files);
          yield* findsOnceThenFixes(repo, finds);
        }),
      );

      it.effect(
        "converted by --fix from running src/, leads exports to dist/ and swaps nothing",
        () =>
          Effect.gen(function* () {
            const { repo, manifest } = yield* withLibrary({
              [MANIFEST]: libraryManifest({
                exports: {
                  "./package.json": "./package.json",
                  ".": "./src/index.ts",
                  "./*": "./src/*.ts",
                  "./internal/*": null,
                },
                scripts: { build: "tsrs -b tsconfig.build.json" },
                publishConfig: {
                  access: "public",
                  imports: {},
                  exports: { "./package.json": "./package.json", ".": "./dist/index.js" },
                },
              }),
              [BUILD_CONFIG]: JSON.stringify({
                compilerOptions: { declaration: true, sourceMap: true },
                references: [],
              }),
            });
            expect((yield* run(repo, ["pkg", "check", "--fix"])).code).toBe(0);
            const fixed = yield* manifest("packages/c");
            expect(fixed.exports).toEqual({
              "./package.json": "./package.json",
              ".": "./dist/index.js",
              "./*": "./dist/*.js",
              "./internal/*": null,
            });
            expect(fixed.publishConfig).toEqual({ access: "public" });
            expect(fixed.scripts).toEqual({
              build: "(rm -rf ./dist && tsrs -b tsconfig.build.json)",
              dev: "tsrs -b tsconfig.build.json --watch",
            });
            expect(JSON.parse(yield* repo.draft.readFileString(BUILD_CONFIG))).toEqual({
              compilerOptions: TestRepo.libraryCompilerOptions,
              references: [],
            });
          }),
      );
    });

    describe("a private package", () => {
      it.effect("keeps source exports without a public build config", () =>
        Effect.gen(function* () {
          const exports = { "./package.json": "./package.json", ".": "./src/index.ts" };
          const { repo, manifest, exists } = yield* inMemory({
            files: {
              ...TestRepo.PACKAGES,
              ...TestRepo.privatePackage("foo", { exports, imports: IMPORTS }),
            },
          });
          expect((yield* run(repo, ["pkg", "check", "--fix"])).code).toBe(0);
          expect((yield* manifest("packages/foo")).exports).toEqual(exports);
          expect((yield* manifest("packages/foo")).scripts).toBeUndefined();
          expect(yield* exists("/repo/packages/foo/tsconfig.build.json")).toBe(false);
          expect(yield* exists("/repo/packages/foo/vite.config.ts")).toBe(false);
        }),
      );
    });

    it.effect("says what to do about a Finding that needs a decision", () =>
      Effect.gen(function* () {
        const { repo } = yield* inMemory({
          files: {
            ...TestRepo.PACKAGES,
            ...TestRepo.privatePackage("foo", { publishConfig: { access: "public" } }),
          },
        });
        const outcome = yield* run(repo, ["pkg", "check"]);
        expect(outcome.code).toBe(1);
        expect(outcome.stderr).toContain(
          [
            "  [packages/foo/package.json]: private package has publishConfig",
            "    delete it, or make the package public",
          ].join("\n"),
        );
      }),
    );

    it.effect("--fix writes what it can, and lists each file before saying what holds", () =>
      Effect.gen(function* () {
        const { exists, manifest, repo } = yield* inMemory({ files: toFix });
        const outcome = yield* run(repo, ["pkg", "check", "--fix"]);
        expect(outcome.code).toBe(0);
        expect(outcome.stdout.split("\n")).toEqual([
          "[created] packages/c/tsconfig.build.json",
          "[updated] packages/foo/package.json",
          expect.stringMatching(/^\[pass\] /),
        ]);
        expect(yield* exists(BUILD_CONFIG)).toBe(true);
        expect(yield* manifest("packages/foo")).toMatchObject(FIXED);
      }),
    );

    it.effect("--fix --json reports the files and vp fmt as run", () =>
      Effect.gen(function* () {
        const { repo } = yield* inMemory({ files: toFix });
        const outcome = yield* run(repo, ["pkg", "check", "--fix", "--json"]);
        expect(outcome.code).toBe(0);
        expect(JSON.parse(outcome.stdout)).toEqual({
          dryRun: false,
          changes: [
            { _tag: "Create", path: BUILD_CONFIG },
            { _tag: "Update", path: FOO_MANIFEST },
          ],
          runs: ["vp fmt"],
          userRuns: [],
        });
      }),
    );

    it.effect("--fix fails on what is left, naming what it wrote", () =>
      Effect.gen(function* () {
        const { repo } = yield* inMemory({ files: toFixAndDecide });
        const outcome = yield* run(repo, ["pkg", "check", "--fix"]);
        expect(outcome.code).toBe(1);
        expect(outcome.stdout).toBe("");
        const [wrote = "", left = ""] = outcome.stderr.split("ERROR");
        expect(wrote).toContain("packages/c/tsconfig.build.json");
        expect(wrote).toContain("packages/foo/package.json");
        expect(problemsIn(left)).toEqual([
          expect.stringMatching(/^ {2}\[packages\/foo\/package\.json\]: .*publishConfig/),
        ]);
      }),
    );

    it.effect.each([
      { method: "readFile", fails: "Failed to read" },
      { method: "writeFile", fails: "Failed to write" },
    ] as const)("a file the disk refuses fails naming it: $fails", ({ method, fails }) =>
      Effect.gen(function* () {
        const { failNextOnDisk, repo } = yield* inMemory({ files: toFix });
        yield* failNextOnDisk({ path: FOO_MANIFEST, reason: "PermissionDenied", method });
        const outcome = yield* run(repo, ["pkg", "check", "--fix"]);
        expect(outcome.code).toBe(1);
        expect(outcome.stderr).toContain(`ERROR\n  ${fails} packages/foo/package.json`);
      }),
    );
  });

  describe("dep add", () => {
    const args = ["dep", "add", "@acme/a", "@acme/b"];
    /** With `@repo/tooling`, a private package that can be a dependency. */
    const withTooling = {
      ...TestRepo.PACKAGES,
      ...TestRepo.privatePackage("tooling", {
        exports: { ".": "./src/index.ts" },
        imports: { "#src/*": "./src/*.ts" },
      }),
    };

    it.effect("lists it in dependencies, commits with the install, and says what it added", () =>
      Effect.gen(function* () {
        const { commits, manifest, repo } = yield* inMemory();
        const outcome = yield* run(repo, args);
        expect(outcome.code).toBe(0);
        expect((yield* manifest("packages/a")).dependencies).toEqual({ "@acme/b": "workspace:*" });
        expect((yield* commits).map((commit) => commit.runs)).toEqual([["vp install", "vp fmt"]]);
        expect(outcome.stdout).toBe("[added] @acme/b to dependencies of @acme/a");
      }),
    );

    it.effect.each([
      { flag: "--dev", field: "devDependencies", specifier: "workspace:*" },
      { flag: "--peer", field: "peerDependencies", specifier: "workspace:^" },
    ])("$flag lists it in $field", ({ flag, field, specifier }) =>
      Effect.gen(function* () {
        const { manifest, repo } = yield* inMemory();
        const outcome = yield* run(repo, [...args, flag]);
        expect(outcome.code).toBe(0);
        expect(yield* manifest("packages/a")).toMatchObject({ [field]: { "@acme/b": specifier } });
        expect(outcome.stdout).toBe(`[added] @acme/b to ${field} of @acme/a`);
      }),
    );

    it.effect("--dev with --peer is refused, saying which to keep, and changes nothing", () =>
      Effect.gen(function* () {
        const { commits, repo } = yield* inMemory();
        const outcome = yield* run(repo, [...args, "--dev", "--peer"]);
        expect(outcome.code).toBe(1);
        expect(outcome.stderr).toContain(
          "--dev and --peer can't be given together; pass only one: --dev for a package only tests and tools use, --peer for one the consumer provides",
        );
        expect(outcome.stdout).toBe("");
        expect(yield* commits).toEqual([]);
      }),
    );

    it.effect("says where it moved it from", () =>
      Effect.gen(function* () {
        const { repo } = yield* inMemory({ files: LINKED });
        const outcome = yield* run(repo, [...args, "--dev"]);
        expect(outcome.code).toBe(0);
        expect(outcome.stdout).toBe(
          "[moved] @acme/b to devDependencies of @acme/a, from dependencies",
        );
      }),
    );

    describe("a cycle, which stops builds", () => {
      const onA = { "@acme/a": "workspace:*" };
      const onC = { "@acme/c": "workspace:*" };
      /** `@acme/b`, a public Library, with `json` in its manifest. */
      const libraryB = (json: object) => ({
        ...TestRepo.PACKAGES,
        ...TestRepo.publicPackage("b", { json }),
      });
      /** `@acme/c`, a public CLI that lists `dev` in its devDependencies. */
      const cli = (dev: object = {}) =>
        TestRepo.publicCli("c", {
          devDependencies: { "@camocado/clikit": "^0.0.0", ...dev },
        });

      it.effect.each([
        {
          cycle: "devDependencies both ways",
          files: libraryB({ devDependencies: onA }),
          args: [...args, "--dev"],
          names: "@acme/a -> @acme/b -> @acme/a",
        },
        {
          cycle: "dependencies one way, devDependencies back",
          files: libraryB({ devDependencies: onA }),
          args,
          names: "@acme/a -> @acme/b -> @acme/a",
        },
        {
          cycle: "a Library adding a public CLI that bundles it",
          files: { ...TestRepo.PACKAGES, ...cli(onA) },
          args: ["dep", "add", "@acme/a", "@acme/c"],
          names: "@acme/a -> @acme/c -> @acme/a",
        },
        {
          cycle: "a public CLI adding a Library that depends on it",
          files: { ...libraryB({ dependencies: onC }), ...cli() },
          args: ["dep", "add", "@acme/c", "@acme/b"],
          names: "@acme/c -> @acme/b -> @acme/c",
        },
        {
          cycle: "peerDependencies, through a third package",
          files: {
            ...libraryB({ dependencies: { "@repo/foo": "workspace:*" } }),
            ...TestRepo.privatePackage("foo", { peerDependencies: onA }),
          },
          args,
          names: "@acme/a -> @acme/b -> @repo/foo -> @acme/a",
        },
      ])("is refused, naming its packages, and writes nothing: $cycle", ({ files, args, names }) =>
        Effect.gen(function* () {
          const { commits, repo } = yield* inMemory({ files });
          const outcome = yield* run(repo, args);
          expect(outcome.code).toBe(1);
          expect(outcome.stderr).toContain(`${names} would be a cycle`);
          expect(outcome.stdout).toBe("");
          expect(yield* commits).toEqual([]);
        }),
      );

      it.effect("says why, and what to do, which --dev is not", () =>
        Effect.gen(function* () {
          const { repo } = yield* inMemory({ files: libraryB({ dependencies: onA }) });
          const { stderr } = yield* run(repo, args);
          expect(stderr).toContain(
            "@acme/a -> @acme/b -> @acme/a would be a cycle through dependencies, devDependencies or peerDependencies, which stops vp run -r build once one of them has a build script; move what they share into a package both depend on",
          );
          expect(stderr).not.toContain("--dev");
        }),
      );

      it.effect("is none through optionalDependencies, which builds don't follow", () =>
        Effect.gen(function* () {
          const { repo } = yield* inMemory({ files: libraryB({ optionalDependencies: onA }) });
          expect((yield* run(repo, args)).code).toBe(0);
        }),
      );
    });

    it.effect("already listed there: succeeds, commits nothing and says so", () =>
      Effect.gen(function* () {
        const { commits, repo } = yield* inMemory({ files: LINKED });
        const outcome = yield* run(repo, args);
        expect(outcome.code).toBe(0);
        expect(yield* commits).toEqual([]);
        expect(outcome.stdout).toBe("[unchanged] @acme/a already has @acme/b in dependencies");
        expect(outcome.stderr).toBe("");
      }),
    );

    describe("to a public CLI, whose bundle holds what it depends on", () => {
      /** `@acme/c`, a public CLI that lists `dev` in its devDependencies. */
      const withCli = (dev: object = {}) =>
        inMemory({
          files: {
            ...withTooling,
            ...TestRepo.publicCli("c", {
              devDependencies: { "@camocado/clikit": "^0.0.0", ...dev },
            }),
          },
        });
      const toCli = ["dep", "add", "@acme/c", "@acme/b"];

      it.effect("lists it in devDependencies, and says so", () =>
        Effect.gen(function* () {
          const { manifest, repo } = yield* withCli();
          const outcome = yield* run(repo, toCli);
          expect(outcome.code).toBe(0);
          expect(outcome.stdout).toBe("[added] @acme/b to devDependencies of @acme/c");
          const written = yield* manifest("packages/c");
          expect(written.devDependencies).toMatchObject({ "@acme/b": "workspace:*" });
          expect(written).not.toHaveProperty("dependencies");
        }),
      );

      it.effect.each([{ flags: [] }, { flags: ["--dry-run"] }])(
        "--json with $flags names the field it is in",
        ({ flags }) =>
          Effect.gen(function* () {
            const { repo } = yield* withCli();
            const outcome = yield* run(repo, [...toCli, "--json", ...flags]);
            expect(JSON.parse(outcome.stdout)).toMatchObject({
              field: "devDependencies",
              bundled: true,
              change: { _tag: "Added", field: "devDependencies" },
            });
          }),
      );

      it.effect("already listed there: succeeds, changes and runs nothing, and says so", () =>
        Effect.gen(function* () {
          const { commits, repo } = yield* withCli({ "@acme/b": "workspace:*" });
          const outcome = yield* run(repo, toCli);
          expect(outcome.code).toBe(0);
          expect(outcome.stdout).toBe("[unchanged] @acme/c already has @acme/b in devDependencies");
          expect(yield* commits).toEqual([]);
          const json = JSON.parse((yield* run(repo, [...toCli, "--json"])).stdout);
          expect(json).toMatchObject({ runs: [], change: { _tag: "Unchanged" } });
        }),
      );

      it.effect.each([{ flags: [] }, { flags: ["--dev"] }])(
        "with $flags, takes a private package, with no note on where to import it",
        ({ flags }) =>
          Effect.gen(function* () {
            const { repo } = yield* withCli();
            const outcome = yield* run(repo, ["dep", "add", "@acme/c", "@repo/tooling", ...flags]);
            expect(outcome.code).toBe(0);
            expect(outcome.stdout).toBe("[added] @repo/tooling to devDependencies of @acme/c");
            expect(outcome.stderr).toBe("");
          }),
      );

      it.effect("--peer still lists it in peerDependencies", () =>
        Effect.gen(function* () {
          const { manifest, repo } = yield* withCli();
          const outcome = yield* run(repo, [...toCli, "--peer"]);
          expect(outcome.code).toBe(0);
          expect((yield* manifest("packages/c")).peerDependencies).toEqual({
            "@acme/b": "workspace:^",
          });
        }),
      );

      it.effect("offers no package its devDependencies already list", () =>
        Effect.gen(function* () {
          const { repo } = yield* withCli({ "@acme/b": "workspace:*" });
          const outcome = yield* run(repo, ["dep", "add", "@acme/c"]);
          expect(outcome.stderr).toContain(
            "Available: @acme/a (packages/a), @repo/tooling (packages/tooling)\n",
          );
        }),
      );
    });

    it.effect("to a private CLI, lists it in dependencies", () =>
      Effect.gen(function* () {
        const { manifest, repo } = yield* inMemory({
          files: {
            ...TestRepo.PACKAGES,
            ...TestRepo.privatePackage("cli", {
              bin: { cli: "./src/bin.ts" },
              exports: { "./package.json": "./package.json" },
            }),
          },
        });
        const outcome = yield* run(repo, ["dep", "add", "@repo/cli", "@acme/b"]);
        expect(outcome.code).toBe(0);
        expect((yield* manifest("packages/cli")).dependencies).toEqual({
          "@acme/b": "workspace:*",
        });
      }),
    );

    it.effect("--help says which field a public CLI's dependency goes in", () =>
      Effect.gen(function* () {
        const { repo } = yield* inMemory();
        const { stdout } = yield* run(repo, ["dep", "add", "--help"]);
        expect(stdout.replace(/\s+/g, " ")).toContain("a public CLI's in devDependencies");
      }),
    );

    it.effect.each([{ flags: ["--dev"] }, { flags: ["--dev", "--dry-run"] }])(
      "with $flags, a private dependency of a public package notes where it may be imported",
      ({ flags }) =>
        Effect.gen(function* () {
          const { repo } = yield* inMemory({ files: withTooling });
          const outcome = yield* run(repo, ["dep", "add", "@acme/a", "@repo/tooling", ...flags]);
          expect(outcome.code).toBe(0);
          expect(outcome.stderr).toBe(
            "[note] @repo/tooling is private: import it only from tests; public code that imports it fails once installed from npm",
          );
        }),
    );

    it.effect("--dry-run lists what it would write and run, and commits nothing", () =>
      Effect.gen(function* () {
        const { manifest, repo } = yield* inMemory();
        const outcome = yield* run(repo, [...args, "--dry-run"]);
        expect(outcome.code).toBe(0);
        expect(wouldDo(outcome.stdout)).toEqual([
          "  update packages/a/package.json",
          "  update packages/a/tsconfig.build.json",
          "  run    vp install",
          "  run    vp fmt",
        ]);
        expect(yield* manifest("packages/a")).not.toHaveProperty("dependencies");
      }),
    );

    it.effect("--json gives the Result", () =>
      Effect.gen(function* () {
        const { repo } = yield* inMemory();
        const outcome = yield* run(repo, [...args, "--json"]);
        expect(outcome.code).toBe(0);
        expect(JSON.parse(outcome.stdout)).toEqual({
          dryRun: false,
          changes: dependencyChanges,
          runs: ["vp install", "vp fmt"],
          userRuns: [],
          target: { packageName: "@acme/a", packagePath: "/repo/packages/a" },
          targetVisibility: "public",
          dependency: "@acme/b",
          dependencyVisibility: "public",
          field: "dependencies",
          bundled: false,
          change: { _tag: "Added", field: "dependencies" },
        });
      }),
    );

    it.effect("with nobody to ask, names the arguments to pass, listing the choices", () =>
      Effect.gen(function* () {
        const { repo } = yield* inMemory();
        const outcome = yield* run(repo, ["dep", "add"]);
        expect(outcome.code).toBe(1);
        expect(outcome.stderr).toContain(
          "so pass <target>. Available: @acme/a (packages/a), @acme/b (packages/b), @repo/foo (packages/foo)\n  rk dep add <target> <dependency>",
        );
      }),
    );

    it.effect("with the target given, names the dependency to pass, listing what it can add", () =>
      Effect.gen(function* () {
        const { repo } = yield* inMemory();
        const outcome = yield* run(repo, ["dep", "add", "@acme/a", "--dev"]);
        expect(outcome.code).toBe(1);
        expect(outcome.stderr).toContain(
          "so pass <dependency>. Available: @acme/b (packages/b)\n  rk dep add @acme/a --dev <dependency>",
        );
      }),
    );

    it.effect("of a package on itself, refuses saying so, and writes nothing", () =>
      Effect.gen(function* () {
        const { commits, repo } = yield* inMemory();
        const outcome = yield* run(repo, ["dep", "add", "@acme/a", "@acme/a"]);
        expect(outcome.code).toBe(1);
        expect(outcome.stderr).toContain(
          "ERROR\n  @acme/a can't depend on itself; name another package as the dependency",
        );
        expect(yield* commits).toEqual([]);
      }),
    );

    it.effect(
      "of a package with neither exports nor bin, refuses saying there is nothing to use",
      () =>
        Effect.gen(function* () {
          const { commits, repo } = yield* inMemory({
            files: { ...TestRepo.PACKAGES, ...TestRepo.privatePackage("bar") },
          });
          const outcome = yield* run(repo, ["dep", "add", "@repo/bar", "@repo/foo"]);
          expect(outcome.code).toBe(1);
          expect(outcome.stderr).toContain(
            "ERROR\n  @repo/foo can't be a dependency: its package.json has neither exports nor bin, so there is nothing to import or run; add one to it, or name a package that has one",
          );
          expect(yield* commits).toEqual([]);
        }),
    );

    it.effect.each([{ flags: [] }, { flags: ["--peer"] }])(
      "of a public package on a private one, with $flags, refuses without --dev",
      ({ flags }) =>
        Effect.gen(function* () {
          const { commits, repo } = yield* inMemory({ files: withTooling });
          const outcome = yield* run(repo, ["dep", "add", "@acme/a", "@repo/tooling", ...flags]);
          expect(outcome.code).toBe(1);
          expect(outcome.stderr).toContain(
            "ERROR\n  @acme/a is public and @repo/tooling is private; make @repo/tooling public, or add it with --dev if only tests use it",
          );
          expect(yield* commits).toEqual([]);
        }),
    );

    it.effect("of a package the target installs from npm, refuses saying how to remove it", () =>
      Effect.gen(function* () {
        const { commits, repo } = yield* inMemory({ files: FROM_NPM });
        const outcome = yield* run(repo, args);
        expect(outcome.code).toBe(1);
        expect(outcome.stderr).toContain(
          "ERROR\n  @acme/a installs @acme/b from npm (^1.0.0); remove it with your package manager first",
        );
        expect(yield* commits).toEqual([]);
      }),
    );
  });

  describe("dep rm", () => {
    const args = ["dep", "rm", "@acme/a", "@acme/b"];
    const linked = inMemory({ files: LINKED });

    it.effect("removes it, then says to check for imports left behind", () =>
      Effect.gen(function* () {
        const { manifest, repo } = yield* linked;
        const { code, written } = yield* run(repo, [...args, "--auto-confirm"]);
        expect(code).toBe(0);
        expect(yield* manifest("packages/a")).not.toHaveProperty("dependencies");
        expect(written).toEqual([
          { to: "stdout", text: "[removed] @acme/b from dependencies of @acme/a" },
          {
            to: "stderr",
            text: "[next] run vpr check: @acme/a may still import @acme/b",
          },
        ]);
      }),
    );

    it.effect("keeps the target's other entries, and drops the build reference", () =>
      Effect.gen(function* () {
        const { manifest, repo } = yield* inMemory({
          files: {
            ...TestRepo.PACKAGES,
            ...TestRepo.publicPackage("a", {
              json: { dependencies: { "@acme/b": "workspace:*", effect: "catalog:" } },
              references: ["b"],
            }),
          },
        });
        expect((yield* run(repo, [...args, "--auto-confirm"])).code).toBe(0);
        expect((yield* manifest("packages/a")).dependencies).toEqual({ effect: "catalog:" });
        const buildConfig = yield* repo.draft.readFileString(
          `${root}/packages/a/tsconfig.build.json`,
        );
        expect(buildConfig).not.toContain("../b/tsconfig.build.json");
      }),
    );

    it.effect("under --no-install, the install and format come before the check", () =>
      Effect.gen(function* () {
        const { repo } = yield* linked;
        const outcome = yield* run(repo, [...args, "--auto-confirm", "--no-install"]);
        expect(outcome.code).toBe(0);
        const [install = "", check = "", ...rest] = outcome.stderr.split("\n");
        expect(install).toMatch(/vp install.*vp fmt/);
        expect(check).toContain("vpr check");
        expect(rest).toEqual([]);
      }),
    );

    it.effect(
      "without --auto-confirm and without a terminal, refuses with the command to run",
      () =>
        Effect.gen(function* () {
          const { commits, repo } = yield* linked;
          const outcome = yield* run(repo, args);
          expect(outcome.code).toBe(1);
          expect(outcome.stderr).toContain("rk dep rm @acme/a @acme/b --auto-confirm");
          expect(outcome.stdout).toBe("");
          expect(yield* commits).toEqual([]);
        }),
    );

    it.effect("at a terminal, removes it once the answer is yes", () =>
      Effect.gen(function* () {
        const { manifest, repo } = yield* linked;
        const outcome = yield* run(repo, args, { terminal: TestTerminal.inputText("y") });
        expect(outcome.code).toBe(0);
        expect(yield* manifest("packages/a")).not.toHaveProperty("dependencies");
      }),
    );

    it.effect.each([
      { key: "n", pressed: TestTerminal.inputText("n") },
      { key: "Enter", pressed: ENTER },
    ])("at a terminal, answered $key, removes nothing and says so", ({ pressed }) =>
      Effect.gen(function* () {
        const { commits, repo } = yield* linked;
        const outcome = yield* run(repo, args, { terminal: pressed });
        expect(outcome.code).toBe(0);
        expect(outcome.stdout).toBe("[aborted] nothing removed");
        expect(yield* commits).toEqual([]);
      }),
    );

    it.effect("Ctrl-C at the confirmation interrupts, removing nothing", () =>
      Effect.gen(function* () {
        const { commits, repo } = yield* linked;
        expect((yield* run(repo, args, { terminal: Effect.void })).code).toBe(130);
        expect(yield* commits).toEqual([]);
      }),
    );

    it.effect("--json gives the Result", () =>
      Effect.gen(function* () {
        const { repo } = yield* linked;
        const outcome = yield* run(repo, [...args, "--auto-confirm", "--json"]);
        expect(outcome.code).toBe(0);
        expect(JSON.parse(outcome.stdout)).toEqual({
          _tag: "Removed",
          dryRun: false,
          changes: dependencyChanges,
          runs: ["vp install", "vp fmt"],
          userRuns: [],
          target: { packageName: "@acme/a", packagePath: "/repo/packages/a" },
          dependency: "@acme/b",
          fields: ["dependencies"],
        });
      }),
    );

    it.effect("--dry-run never asks: it lists what would change, with no advice to check", () =>
      Effect.gen(function* () {
        const { commits, repo } = yield* linked;
        const outcome = yield* run(repo, [...args, "--dry-run"]);
        expect(outcome.code).toBe(0);
        expect(outcome.stdout.split("\n")).toContain("  update packages/a/package.json");
        expect(outcome.stderr).toBe("");
        expect(yield* commits).toEqual([]);
      }),
    );

    it.effect("not listed: succeeds without asking, commits nothing and says so", () =>
      Effect.gen(function* () {
        const { commits, repo } = yield* inMemory();
        const outcome = yield* run(repo, args);
        expect(outcome.code).toBe(0);
        expect(yield* commits).toEqual([]);
        expect(outcome.stdout).toBe("[unchanged] @acme/a doesn't list @acme/b");
        expect(outcome.stderr).toBe("");
      }),
    );

    it.effect("of a package the target installs from npm, refuses saying how to remove it", () =>
      Effect.gen(function* () {
        const { commits, repo } = yield* inMemory({ files: FROM_NPM });
        const outcome = yield* run(repo, [...args, "--auto-confirm"]);
        expect(outcome.code).toBe(1);
        expect(outcome.stderr).toContain(
          "ERROR\n  @acme/a installs @acme/b from npm (^1.0.0), not as a Repo dependency; remove it with your package manager",
        );
        expect(yield* commits).toEqual([]);
      }),
    );

    it.effect("of a package the target lists as a folder, refuses saying so", () =>
      Effect.gen(function* () {
        const { repo } = yield* inMemory({
          files: {
            ...TestRepo.PACKAGES,
            ...TestRepo.privatePackage("foo", { dependencies: { "@acme/b": "link:../b" } }),
          },
        });
        const outcome = yield* run(repo, ["dep", "rm", "@repo/foo", "@acme/b", "--auto-confirm"]);
        expect(outcome.code).toBe(1);
        expect(outcome.stderr).toContain("installs @acme/b from the disk (link:../b), not as");
      }),
    );

    it.effect("of a target that isn't a package, fails listing those it could be", () =>
      Effect.gen(function* () {
        const { commits, repo } = yield* inMemory();
        const outcome = yield* run(repo, ["dep", "rm", "@acme/nope", "@acme/b", "--auto-confirm"]);
        expect(outcome.code).toBe(1);
        expect(outcome.stderr).toContain(
          "ERROR\n  no package in packages/ or apps/ is named @acme/nope. Available: @acme/a (packages/a), @acme/b (packages/b), @repo/foo (packages/foo)",
        );
        expect(yield* commits).toEqual([]);
      }),
    );

    it.effect("of a target that isn't a package, given alone, fails before offering anything", () =>
      Effect.gen(function* () {
        const { repo } = yield* inMemory();
        const outcome = yield* run(repo, ["dep", "rm", "@acme/nope"], { terminal: Effect.void });
        expect(outcome.code).toBe(1);
        expect(outcome.stderr).toContain("is named @acme/nope");
      }),
    );

    it.effect("with nobody to ask, lists the target's Repo dependencies", () =>
      Effect.gen(function* () {
        const { repo } = yield* linked;
        const outcome = yield* run(repo, ["dep", "rm", "@acme/a"]);
        expect(outcome.code).toBe(1);
        expect(outcome.stderr).toContain(
          "so pass <dependency>. Available: @acme/b (packages/b)\n  rk dep rm @acme/a <dependency>",
        );
      }),
    );
  });

  describe("the packages dep add and dep rm offer", () => {
    const offering = inMemory({
      files: {
        ...TestRepo.EMPTY,
        ...TestRepo.privatePackage("a", {
          devDependencies: { "@repo/b": "workspace:*", zod: "^4.0.0" },
        }),
        ...TestRepo.privatePackage("b", { exports: EXPORTS }),
        ...TestRepo.privatePackage("c", { exports: EXPORTS }),
        ...manifestIn("packages/repokit", {
          name: "@camocado/repokit",
          bin: { rk: "./src/bin.ts" },
        }),
        ...manifestIn("apps/api", { name: "@repo/api", private: true, exports: EXPORTS }),
        ...manifestIn("apps/web", { name: "@repo/web", private: true }),
      },
    });

    it.effect("as targets, are the packages and the apps, never the root", () =>
      Effect.gen(function* () {
        const { repo } = yield* offering;
        expect((yield* run(repo, ["dep", "add"])).stderr).toContain(
          "Available: @camocado/repokit (packages/repokit), @repo/a (packages/a), @repo/api (apps/api), @repo/b (packages/b), @repo/c (packages/c), @repo/web (apps/web)\n",
        );
      }),
    );

    it.effect.each([
      { flags: ["--dev"], offered: "@camocado/repokit (packages/repokit), @repo/c (packages/c)" },
      {
        flags: [],
        offered: "@camocado/repokit (packages/repokit), @repo/b (packages/b), @repo/c (packages/c)",
      },
    ])(
      "to add with $flags, are those with exports or a bin, but an app, the target and what the field lists",
      ({ flags, offered }) =>
        Effect.gen(function* () {
          const { repo } = yield* offering;
          const outcome = yield* run(repo, ["dep", "add", "@repo/a", ...flags]);
          expect(outcome.stderr).toContain(`Available: ${offered}\n`);
        }),
    );

    it.effect("to remove, are the target's dependencies in the Repo, none from npm", () =>
      Effect.gen(function* () {
        const { repo } = yield* offering;
        expect((yield* run(repo, ["dep", "rm", "@repo/a"])).stderr).toContain(
          "Available: @repo/b (packages/b)\n",
        );
      }),
    );
  });

  describe("in a Repo that groups packages in packages/tooling/, with tools/ not managed", () => {
    const grouped = inMemory({
      files: {
        ...TestRepo.EMPTY,
        ...TestRepo.privatePackage("a"),
        ...manifestIn("packages/tooling/b", { name: "@repo/b", private: true, exports: EXPORTS }),
        ...manifestIn("packages/tooling/deep/d", { name: "@repo/d", private: true }),
        ...manifestIn("packages/c", { name: "@acme/c" }),
        ...manifestIn("tools/gen", {
          name: "@repo/gen",
          private: true,
          exports: EXPORTS,
          dependencies: { "@repo/b": "workspace:*" },
        }),
      },
      // A group folder needs its own pattern for pnpm to list what is in it.
      patterns: ["packages/*", "packages/*/*", "packages/tooling/deep/*", "tools/*"],
    });

    /** Every package under packages/, as a refusal lists it; the public one first. */
    const managed = [
      "@acme/c (packages/c)",
      "@repo/a (packages/a)",
      "@repo/b (packages/tooling/b)",
      "@repo/d (packages/tooling/deep/d)",
    ];

    it.effect.each([
      {
        args: ["pkg", "rm", "@repo/gen", "--auto-confirm"],
        where: "packages/",
        available: managed,
      },
      {
        args: ["pkg", "make-public", "@repo/gen"],
        where: "packages/",
        available: managed.slice(1),
      },
      {
        args: ["dep", "add", "@repo/gen", "@repo/b"],
        where: "packages/ or apps/",
        available: managed,
      },
      {
        args: ["dep", "rm", "@repo/gen", "@repo/b", "--auto-confirm"],
        where: "packages/ or apps/",
        available: managed,
      },
    ])(
      "$args refuses a package in tools/, listing those under packages/ it could be, at any depth",
      ({ args, where, available }) =>
        Effect.gen(function* () {
          const { commits, repo } = yield* grouped;
          const outcome = yield* run(repo, args);
          expect(outcome.code).toBe(1);
          // The whole list: the message ends with it.
          const listed = `no package in ${where} is named @repo/gen. Available: ${available.join(", ")}`;
          expect(outcome.stderr.slice(-listed.length)).toBe(listed);
          expect(yield* commits).toEqual([]);
        }),
    );

    it.effect("pkg rm refuses a package one in tools/ depends on, naming it", () =>
      Effect.gen(function* () {
        const { repo } = yield* grouped;
        const outcome = yield* run(repo, ["pkg", "rm", "@repo/b", "--auto-confirm"]);
        expect(outcome.code).toBe(1);
        expect(outcome.stderr).toContain("\n  tools/gen/package.json (dependencies)");
      }),
    );

    it.effect("dep add offers a package in tools/ as a dependency", () =>
      Effect.gen(function* () {
        const { repo } = yield* grouped;
        expect((yield* run(repo, ["dep", "add", "@repo/a"])).stderr).toContain(
          "Available: @repo/b (packages/tooling/b), @repo/gen (tools/gen)\n",
        );
      }),
    );

    it.effect("pkg make-public renames a grouped package", () =>
      Effect.gen(function* () {
        const { manifest, repo } = yield* grouped;
        expect((yield* run(repo, ["pkg", "make-public", "@repo/b", "--no-install"])).code).toBe(0);
        expect((yield* manifest("packages/tooling/b")).name).toBe("@acme/b");
      }),
    );

    it.effect("pkg make-public renames it where a package in tools/ lists it", () =>
      Effect.gen(function* () {
        const { manifest, repo } = yield* grouped;
        expect((yield* run(repo, ["pkg", "make-public", "@repo/b", "--no-install"])).code).toBe(0);
        expect((yield* manifest("tools/gen")).dependencies).toEqual({ "@acme/b": "workspace:*" });
      }),
    );
  });

  describe("a question that picks a package", () => {
    /** The escape character every terminal code starts with. */
    const ESC = "\u001b";
    /** A frame as it reads, without its escape codes or the spaces that end a line. */
    const linesShown = (frame = "") =>
      frame
        .replace(new RegExp(`${ESC}\\[[0-9;?]*[A-Za-z]`, "g"), "")
        .split("\n")
        .map((line) => line.trimEnd());
    const everyPackage = [
      "❯ @acme/a     packages/a",
      "  @acme/b     packages/b",
      "  @repo/foo   packages/foo",
    ];
    /** A Repo where `@acme/a` depends on `@acme/b`, and on a name no package has. */
    const withGone = inMemory({
      files: {
        ...TestRepo.PACKAGES,
        ...TestRepo.publicPackage("a", {
          json: {
            dependencies: { "@acme/b": "workspace:*" },
            devDependencies: { "@repo/gone": "workspace:*" },
          },
        }),
      },
    });

    it.effect.each([
      { args: ["pkg", "make-public"], choices: ["❯ @repo/foo   packages/foo"] },
      { args: ["dep", "add"], choices: everyPackage },
      { args: ["dep", "add", "@acme/a", "--dev"], choices: ["❯ @acme/b   packages/b"] },
      { args: ["dep", "rm"], choices: everyPackage },
      {
        args: ["pkg", "rm"],
        choices: [
          "❯ @acme/a     public, packages/a",
          "  @acme/b     public, packages/b",
          "  @repo/foo   private, packages/foo",
        ],
      },
    ])("$args shows where each is, beside its name", ({ args, choices }) =>
      Effect.gen(function* () {
        const { repo } = yield* inMemory();
        const asked = yield* run(repo, args, { terminal: Effect.void });
        expect(asked.code).toBe(130);
        expect(linesShown(asked.frames[0]).slice(1)).toEqual(choices);
      }),
    );

    it.effect("shows the name alone once it is picked", () =>
      Effect.gen(function* () {
        const { repo } = yield* inMemory();
        const keys = Effect.all([DOWN, DOWN, ENTER, TestTerminal.inputText("n")]);
        const asked = yield* run(repo, ["pkg", "rm"], { terminal: keys });
        expect(asked.code).toBe(0);
        expect(asked.frames.flatMap((frame) => linesShown(frame))).toContain(
          "✔ Which package? …  @repo/foo",
        );
      }),
    );

    it.effect("with nobody to ask, lists a dependency no package is named by its name alone", () =>
      Effect.gen(function* () {
        const { repo } = yield* withGone;
        const outcome = yield* run(repo, ["dep", "rm", "@acme/a"]);
        expect(outcome.code).toBe(1);
        expect(outcome.stderr).toContain(
          "so pass <dependency>. Available: @acme/b (packages/b), @repo/gone\n",
        );
      }),
    );

    it.effect("shows a dependency no package is named by its name alone, and can pick it", () =>
      Effect.gen(function* () {
        const { manifest, repo } = yield* withGone;
        const keys = Effect.all([DOWN, ENTER, TestTerminal.inputText("y")]);
        const asked = yield* run(repo, ["dep", "rm", "@acme/a"], { terminal: keys });
        expect(asked.code).toBe(0);
        expect(linesShown(asked.frames[0]).slice(1)).toEqual([
          "❯ @acme/b   packages/b",
          "  @repo/gone",
        ]);
        expect((yield* manifest("packages/a")).devDependencies ?? {}).not.toHaveProperty(
          "@repo/gone",
        );
      }),
    );
  });

  describe("jsdoc check", () => {
    /** A Repo with one example, and the command of each compiler that ran, before the project it was given. */
    const withAnExample = Effect.fnUntraced(function* (
      settings = SET_UP[SETTINGS_FILE],
      files: Readonly<Record<string, string>> = ONE_EXAMPLE,
    ) {
      const { ran, repo } = yield* withSettings(settings, { files, exec: fakeCompiler });
      const compilers = Effect.map(ran, (calls) =>
        calls.map((call) =>
          call._tag === "Exec" ? Array.takeWhile(call.tool, (word) => word !== "-p") : call,
        ),
      );
      return { compilers, repo };
    });

    it.effect("given no answer for the compiler, fails the test naming the command", () =>
      Effect.gen(function* () {
        const { repo } = yield* inMemory({ files: ONE_EXAMPLE });
        const exit = yield* Effect.exit(run(repo, ["jsdoc", "check"]));
        expect(String(Exit.isFailure(exit) && Cause.squash(exit.cause))).toContain(
          'to answer "effect-tsgo tsrs ',
        );
      }),
    );

    it.effect("typechecks with the compiler after --, flags included", () =>
      Effect.gen(function* () {
        const { compilers, repo } = yield* withAnExample();
        expect(
          (yield* run(repo, ["jsdoc", "check", "--", "effect-tsgo", "tsrs", "--fast"])).code,
        ).toBe(0);
        expect((yield* run(repo, ["jsdoc", "check", "--json", "--", "tsgo"])).code).toBe(0);
        expect(yield* compilers).toEqual([["effect-tsgo", "tsrs", "--fast"], ["tsgo"]]);
      }),
    );

    it.effect("without --, typechecks with the Repo's compiler under effect-tsgo", () =>
      Effect.gen(function* () {
        const { compilers, repo } = yield* withAnExample();
        expect((yield* run(repo, ["jsdoc", "check"])).code).toBe(0);
        expect(yield* compilers).toEqual([["effect-tsgo", "tsrs"]]);
      }),
    );

    it.effect("runs the compiler alone when effectTsGo is false", () =>
      Effect.gen(function* () {
        const { compilers, repo } = yield* withAnExample(
          SET_UP[SETTINGS_FILE].replace('"effectTsGo": true', '"effectTsGo": false'),
        );
        expect((yield* run(repo, ["jsdoc", "check"])).code).toBe(0);
        expect(yield* compilers).toEqual([["tsrs"]]);
      }),
    );

    describe("with a tool the settings name missing from node_modules/.bin", () => {
      /** A Repo's files, with an example to check, less the bin of each of `bins`. */
      const without = (...bins: ReadonlyArray<string>) =>
        Object.fromEntries(
          Object.entries(ONE_EXAMPLE).filter(
            ([file]) => !bins.some((bin) => file === `${root}/node_modules/.bin/${bin}`),
          ),
        );

      it.effect("fails naming tsCompiler and how to fix it, and runs nothing", () =>
        Effect.gen(function* () {
          const { ran, repo } = yield* inMemory({ files: without("tsrs") });
          const outcome = yield* run(repo, ["jsdoc", "check"]);
          expect(outcome.code).toBe(1);
          expect(outcome.stderr).toContain(
            [
              `  [.rk/settings.json]: "tsCompiler": "tsrs" runs tsrs, which isn't in node_modules/.bin`,
              "    add tsrs to the root's devDependencies and run vp install, or change tsCompiler with rk config --ts-compiler <tsc|tsrs>",
            ].join("\n"),
          );
          expect(yield* ran).toEqual([]);
        }),
      );

      it.effect("fails naming effectTsGo when effect-tsgo is the one missing", () =>
        Effect.gen(function* () {
          const { ran, repo } = yield* inMemory({ files: without("effect-tsgo") });
          const outcome = yield* run(repo, ["jsdoc", "check"]);
          expect(outcome.code).toBe(1);
          expect(outcome.stderr).toContain(
            [
              `  [.rk/settings.json]: "effectTsGo": true runs effect-tsgo, which isn't in node_modules/.bin`,
              "    add @effect/tsgo to the root's devDependencies and run vp install, or change effectTsGo with rk config --no-effect-tsgo",
            ].join("\n"),
          );
          expect(outcome.stderr).not.toContain('"tsCompiler"');
          expect(yield* ran).toEqual([]);
        }),
      );

      it.effect(
        "fails naming each tool missing, tsCompiler first, whichever compiler it names",
        () =>
          Effect.gen(function* () {
            const { ran, repo } = yield* withSettings(
              SET_UP[SETTINGS_FILE].replace('"tsrs"', '"tsc"'),
              { files: without("tsrs", "effect-tsgo") },
            );
            const outcome = yield* run(repo, ["jsdoc", "check"]);
            expect(outcome.code).toBe(1);
            expect(problemsIn(outcome.stderr)).toEqual([
              `  [.rk/settings.json]: "tsCompiler": "tsc" runs tsc, which isn't in node_modules/.bin`,
              `  [.rk/settings.json]: "effectTsGo": true runs effect-tsgo, which isn't in node_modules/.bin`,
            ]);
            expect(yield* ran).toEqual([]);
          }),
      );

      it.effect("looks for no effect-tsgo when effectTsGo is false", () =>
        Effect.gen(function* () {
          const { compilers, repo } = yield* withAnExample(
            SET_UP[SETTINGS_FILE].replace('"effectTsGo": true', '"effectTsGo": false'),
            without("effect-tsgo"),
          );
          expect((yield* run(repo, ["jsdoc", "check"])).code).toBe(0);
          expect(yield* compilers).toEqual([["tsrs"]]);
        }),
      );

      it.effect("checks with a compiler given after --, which it doesn't look for", () =>
        Effect.gen(function* () {
          const { compilers, repo } = yield* withAnExample(
            SET_UP[SETTINGS_FILE],
            without("tsrs", "effect-tsgo"),
          );
          expect((yield* run(repo, ["jsdoc", "check", "--", "tsgo"])).code).toBe(0);
          expect(yield* compilers).toEqual([["tsgo"]]);
        }),
      );
    });

    it.effect("a compiler that can't run fails saying how to name the Repo's", () =>
      Effect.gen(function* () {
        const { repo } = yield* inMemory({
          files: ONE_EXAMPLE,
          exec: () => Effect.succeed({ output: "", exitCode: 254 }),
        });
        const outcome = yield* run(repo, ["jsdoc", "check"]);
        expect(outcome.code).toBe(1);
        expect(outcome.stderr).toContain(
          'effect-tsgo tsrs exited 254 without reporting an error it found. See whether it runs, with vp exec effect-tsgo tsrs --version, or pass another tsc-compatible compiler to jsdoc check after --, or change the Repo\'s with "tsCompiler" and "effectTsGo" in .rk/settings.json',
        );
      }),
    );

    it.effect("says how many examples it checked in each package", () =>
      Effect.gen(function* () {
        const { repo } = yield* compiled(BUILT);
        const outcome = yield* run(repo, ["jsdoc", "check"]);
        expect(outcome.code).toBe(0);
        expect(outcome.stdout.split("\n")).toEqual([
          "[pass] All 3 examples in @acme/a typecheck",
          "[pass] 1 example in @acme/b typechecks",
        ]);
        expect(outcome.stderr).toBe("");
      }),
    );

    it.effect("--json gives the Result, paths absolute", () =>
      Effect.gen(function* () {
        const { repo } = yield* compiled(BUILT);
        const outcome = yield* run(repo, ["jsdoc", "check", "--json"]);
        expect(outcome.code).toBe(0);
        expect(JSON.parse(outcome.stdout)).toEqual({
          checked: 4,
          packages: [
            { packageName: "@acme/a", packagePath: "/repo/packages/a", examples: 3 },
            { packageName: "@acme/b", packagePath: "/repo/packages/b", examples: 1 },
          ],
        });
      }),
    );

    it.effect("leaves out a package without examples, whether or not it has source", () =>
      Effect.gen(function* () {
        const { repo } = yield* compiled({
          ...TestRepo.PACKAGES,
          ...examplesIn("a", "1;"),
          ...examplesIn("foo"),
        });
        const outcome = yield* run(repo, ["jsdoc", "check", "--json"]);
        expect(JSON.parse(outcome.stdout)).toEqual({
          checked: 1,
          packages: [{ packageName: "@acme/a", packagePath: "/repo/packages/a", examples: 1 }],
        });
      }),
    );

    it.effect("fails listing each error at its source line, paths from the root, exit 1", () =>
      Effect.gen(function* () {
        const { repo } = yield* compiled({
          ...TestRepo.PACKAGES,
          ...examplesIn("a", "1;", `const fine = 2\n${WRONG_EXAMPLE}`),
          ...examplesIn("foo", WRONG_EXAMPLE),
        });
        const outcome = yield* run(repo, ["jsdoc", "check"]);
        expect(outcome.code).toBe(1);
        expect(outcome.stdout).toBe("");
        expect(problemsIn(outcome.stderr)).toEqual([
          "  [packages/a/src/index.ts:7:10]: TS2322 Type 'number' is not assignable to type 'string'.",
          "  [packages/foo/src/index.ts:3:10]: TS2322 Type 'number' is not assignable to type 'string'.",
        ]);
      }),
    );

    it.effect.each([
      { found: "nothing", example: "1;", code: 0 },
      { found: "an error", example: WRONG_EXAMPLE, code: 1 },
    ])("having found $found, leaves no folder of its own", ({ example, code }) =>
      Effect.gen(function* () {
        const { ran, repo } = yield* compiled({
          ...TestRepo.PACKAGES,
          ...examplesIn("a", example),
        });
        const files = repo.disk.readDirectory(`${root}/packages/a`, { recursive: true });
        const before = yield* files;
        expect((yield* run(repo, ["jsdoc", "check"])).code).toBe(code);
        expect(yield* ran).toHaveLength(1);
        expect(yield* files).toEqual(before);
      }),
    );

    it.effect.each([{ eol: "\n" }, { eol: "\r\n" }])(
      "indents a message's continuation lines under their error, for lines ending in $eol",
      ({ eol }) =>
        Effect.gen(function* () {
          const { repo } = yield* inMemory({
            files: ONE_EXAMPLE,
            exec: () =>
              Effect.succeed({
                output: [
                  "packages/a/src/index.ts(5,1): error TS2322: Type 'a' is not assignable.",
                  "  Type 'b' is missing 'c'.",
                  "",
                ].join(eol),
                exitCode: 2,
              }),
          });
          const outcome = yield* run(repo, ["jsdoc", "check"]);
          expect(outcome.code).toBe(1);
          expect(outcome.stderr).toContain(
            "TS2322 Type 'a' is not assignable.\n      Type 'b' is missing 'c'.\n  rk jsdoc check:",
          );
        }),
    );

    it.effect("under --json, failures leave stdout empty and go to stderr", () =>
      Effect.gen(function* () {
        const { repo } = yield* compiled({
          ...TestRepo.PACKAGES,
          ...examplesIn("a", WRONG_EXAMPLE),
        });
        const outcome = yield* run(repo, ["jsdoc", "check", "--json"]);
        expect(outcome.code).toBe(1);
        expect(outcome.stdout).toBe("");
        expect(outcome.stderr).toContain("TS2322");
      }),
    );

    it.effect("names the command alone in the closing line, whatever compiler it was given", () =>
      Effect.gen(function* () {
        const { repo } = yield* compiled({
          ...TestRepo.PACKAGES,
          ...examplesIn("a", WRONG_EXAMPLE, WRONG_EXAMPLE),
        });
        const outcome = yield* run(repo, ["jsdoc", "check", "--", "effect-tsgo", "tsrs"]);
        expect(outcome.code).toBe(1);
        expect(outcome.stderr).toContain("\n  rk jsdoc check: 2 problems found");
        expect(outcome.stderr).not.toContain("--fix");
      }),
    );

    it.effect("takes no --fix", () =>
      Effect.gen(function* () {
        const { repo } = yield* inMemory();
        const outcome = yield* run(repo, ["jsdoc", "check", "--fix"]);
        expect(outcome.code).toBe(1);
        expect(outcome.stderr).toContain("--fix");
      }),
    );

    it.effect("its help says it typechecks the examples in JSDoc comments", () =>
      Effect.gen(function* () {
        const { repo } = yield* inMemory();
        const outcome = yield* run(repo, ["jsdoc", "check", "--help"]);
        expect(outcome.code).toBe(0);
        expect(outcome.stdout).toContain("Typecheck the ts examples in JSDoc comments");
        expect(outcome.stdout).toContain("  rk jsdoc check\n");
      }),
    );
  });

  describe("dts check", () => {
    it.effect("a compiler that rejects the config rk gave it fails, saying what it said", () =>
      Effect.gen(function* () {
        // As TypeScript 5.4 answers `es2025`: it checks the types all the same.
        const { repo } = yield* inMemory({
          files: BUILT,
          exec: (tool) => {
            const project = tool.find((word) => word.endsWith("tsconfig.json")) ?? "";
            return Effect.succeed({
              output: [
                `${project}(3,15): error TS6046: Argument for '--target' option must be: 'es5', 'es6'.`,
                `${project.replace("tsconfig.json", "canary.ts")}(1,14): error TS2322: Type 'number' is not assignable to type 'string'.`,
                "",
              ].join("\n"),
              exitCode: 2,
            });
          },
        });
        const outcome = yield* run(repo, ["dts", "check"]);
        expect(outcome.code).toBe(1);
        expect(outcome.stderr).toContain(
          "tsrs exited 2 on the config rk gave it: TS6046 Argument for '--target' option must be: 'es5', 'es6'. Update it, or change",
        );
      }),
    );
  });

  describe("ai-doc check", () => {
    const findingsIn = (repo: InMemory) => findingsOf(repo, ["ai-doc", "check"]);

    it.effect("finding nothing exits 0 and says how many files it checked", () =>
      Effect.gen(function* () {
        const repo = yield* withDocs({ "A.md": "# A\n", "deep/er/B.md": "[a](../../A.md)\n" });
        const outcome = yield* run(repo, ["ai-doc", "check"]);
        expect(outcome.code).toBe(0);
        expect(outcome.stdout).toBe("[pass] All 2 AI docs have no broken skill names or routers");
        expect(outcome.stderr).toBe("");
      }),
    );

    it.effect("--json gives the Result", () =>
      Effect.gen(function* () {
        const repo = yield* withDocs({ "A.md": "# A\n" });
        const outcome = yield* run(repo, ["ai-doc", "check", "--json"]);
        expect(outcome.code).toBe(0);
        expect(JSON.parse(outcome.stdout)).toEqual({ checked: 1 });
      }),
    );

    it.effect(
      "takes a router's link that starts with / from the Repo's root, as md check does",
      () =>
        Effect.gen(function* () {
          const repo = yield* withDocs({
            "+router.md": block("- [A.md](/ai-docs/A.md): a."),
            "A.md": "# A\n",
          });
          expect(yield* findingsIn(repo)).toEqual([]);
        }),
    );

    it.effect("fails listing what is wrong in each file, and what to do about it", () =>
      Effect.gen(function* () {
        const repo = yield* withDocs(
          {
            "CLIKIT.md": "See [[tddd]].\n",
            "+router.md": block("- [CLIKIT.md](./CLIKIT.md): CliKit."),
            "RELEASES.md": "",
          },
          { others: { ".agents/skills/tdd/SKILL.md": "" } },
        );
        const outcome = yield* run(repo, ["ai-doc", "check"]);
        expect(outcome.code).toBe(1);
        expect(outcome.stdout).toBe("");
        expect(outcome.stderr).toContain(
          [
            "ERROR",
            "  [ai-docs/+router.md]: has no link to ./RELEASES.md",
            "    add one, saying what it holds and when to open it",
            "  [ai-docs/CLIKIT.md]: names the skill [[tddd]], which doesn't exist",
            "    name a skill that exists, or remove it",
            "  rk ai-doc check: 2 problems found",
          ].join("\n"),
        );
      }),
    );

    it.effect("leaves where a link or image leads to md check", () =>
      Effect.gen(function* () {
        const repo = yield* withDocs({ "A.md": "[x](./gone.md) ![x](../../gone.png)" });
        expect(yield* findingsIn(repo)).toEqual([]);
      }),
    );

    describe("skill names", () => {
      const text = "Read [[tdd]], then [[gone]].\n\n`[[not-this]]`\n\n```\n[[nor-this]]\n```\n";

      it.effect.each([".agents/skills", ".claude/skills"])("are looked up in %s", (folder) =>
        Effect.gen(function* () {
          const others = { [`${folder}/tdd/SKILL.md`]: "[x](./gone.md) [[gone]]" };
          const repo = yield* withDocs({ "A.md": text }, { others });
          expect(yield* findingsIn(repo)).toEqual([
            "[ai-docs/A.md]: names the skill [[gone]], which doesn't exist",
          ]);
        }),
      );

      it.effect("need a SKILL.md in the skill's folder", () =>
        Effect.gen(function* () {
          const others = { ".agents/skills/tdd/README.md": "" };
          const repo = yield* withDocs({ "A.md": "[[tdd]]" }, { others });
          expect(yield* findingsIn(repo)).toEqual([
            "[ai-docs/A.md]: names the skill [[tdd]], which doesn't exist",
          ]);
        }),
      );

      it.effect("aren't checked in a Repo with neither folder", () =>
        Effect.gen(function* () {
          const repo = yield* withDocs({ "A.md": text });
          expect(yield* findingsIn(repo)).toEqual([]);
        }),
      );
    });

    describe("a router", () => {
      it.effect("without a block is reported, and nothing it lacks with it", () =>
        Effect.gen(function* () {
          const repo = yield* withDocs({
            "+router.md": "- [A.md](./A.md): a.\n",
            "A.md": "",
            "B.md": "",
          });
          const outcome = yield* run(repo, ["ai-doc", "check"]);
          expect(outcome.stderr).toContain(
            [
              "  [ai-docs/+router.md]: has no router block",
              "    list what is beside it, one entry a line, between <!-- router --> and <!-- /router -->",
            ].join("\n"),
          );
          expect(problemsIn(outcome.stderr)).toHaveLength(1);
        }),
      );

      it.effect.each([
        {
          name: "two blocks",
          text: `${block()}${block()}`,
          problem: "has more than one router block",
        },
        {
          name: "no close",
          text: "<!-- router -->\n",
          problem:
            "has a router block without both <!-- router --> and, after it, <!-- /router -->",
        },
        {
          name: "a close before its open",
          text: "<!-- /router -->\n<!-- router -->\n",
          problem:
            "has a router block without both <!-- router --> and, after it, <!-- /router -->",
        },
      ])("with $name is reported", ({ text, problem }) =>
        Effect.gen(function* () {
          const repo = yield* withDocs({ "+router.md": text });
          expect(yield* findingsIn(repo)).toEqual([`[ai-docs/+router.md]: ${problem}`]);
        }),
      );

      it.effect("has only entries in its block, and blank lines", () =>
        Effect.gen(function* () {
          const repo = yield* withDocs({
            "+router.md": block(
              "- [A.md](./A.md): a.",
              "",
              "- [A.md](./A.md)",
              "Some text",
              "- A.md: a.",
            ),
            "A.md": "",
          });
          const outcome = yield* run(repo, ["ai-doc", "check"]);
          expect(problemsIn(outcome.stderr).map((line) => line.trim())).toEqual([
            "[ai-docs/+router.md]: has a line in its router block that isn't an entry: - [A.md](./A.md)",
            "[ai-docs/+router.md]: has a line in its router block that isn't an entry: Some text",
            "[ai-docs/+router.md]: has a line in its router block that isn't an entry: - A.md: a.",
          ]);
          expect(outcome.stderr).toContain(
            "isn't an entry: Some text\n    make it - [name](link): what it holds and when to open it, or move it out of the block",
          );
        }),
      );

      it.effect(
        "needs an entry for every Markdown file and folder beside it, in its block alone",
        () =>
          Effect.gen(function* () {
            const repo = yield* withDocs({
              "+router.md": `See [A.md](./A.md) and [_adrs/](./_adrs/).\n\n${block()}`,
              "A.md": "",
              "_adrs/0001-a.md": "",
              "_tmp/.gitkeep": "",
              "example.ts": "",
            });
            expect(yield* findingsIn(repo)).toEqual([
              "[ai-docs/+router.md]: has no link to ./A.md",
              "[ai-docs/+router.md]: has no link to ./_adrs/",
              "[ai-docs/+router.md]: has no link to ./_tmp/",
            ]);
          }),
      );

      it.effect("links a folder by its path, or by an +router.md in it at any depth", () =>
        Effect.gen(function* () {
          const repo = yield* withDocs({
            "+router.md": block(
              "- [a](./a): a.",
              "- [b](./b/): b.",
              "- [c](./c/+router.md#top): c.",
              "- [d](./d/_ai-docs/+router.md): d.",
              "- [e](./e/E.md): e.",
            ),
            "a/A.md": "",
            "b/B.md": "",
            "c/+router.md": block(),
            "d/_ai-docs/+router.md": block(),
            "e/E.md": "",
          });
          // A file in a folder says nothing of the folder, unless it is its router.
          expect(yield* findingsIn(repo)).toEqual(["[ai-docs/+router.md]: has no link to ./e/"]);
        }),
      );

      it.effect("needs an entry for a git repository beside it, a submodule or not", () =>
        Effect.gen(function* () {
          const { dir, run } = yield* repoOnRealDisk({
            "ai-docs/+router.md": block("- [linked/](./linked/): a clone."),
            "ai-docs/clone/A.md": "",
            "ai-docs/linked/A.md": "",
            "ai-docs/submodule/A.md": "",
          });
          yield* gitInit(dir);
          for (const inside of ["clone", "linked", "submodule"]) {
            yield* gitInside(dir, `ai-docs/${inside}`);
          }
          // As `git submodule add` does, less the clone.
          yield* git(dir, "add", "ai-docs/submodule");
          const outcome = yield* run(["ai-doc", "check"]);
          expect(outcome.code).toBe(1);
          expect(problemsIn(outcome.stderr)).toEqual([
            "  [ai-docs/+router.md]: has no link to ./clone/",
            "  [ai-docs/+router.md]: has no link to ./submodule/",
          ]);
        }),
      );

      it.effect("is checked at any depth, and a folder without one is not a Finding", () =>
        Effect.gen(function* () {
          const repo = yield* withDocs({
            "a/b/+router.md": block(),
            "a/b/C.md": "",
            "a/D.md": "",
          });
          expect(yield* findingsIn(repo)).toEqual([
            "[ai-docs/a/b/+router.md]: has no link to ./C.md",
          ]);
        }),
      );

      it.effect("needs no link to what git ignores, or to node_modules", () =>
        Effect.gen(function* () {
          const repo = yield* withDocs(
            {
              "+router.md": block(),
              "draft.md": "",
              "cache/a.md": "",
              "node_modules/effect/README.md": "[x](./gone.md)",
            },
            { others: { ".gitignore": "ai-docs/draft.md\nai-docs/cache/\n" } },
          );
          expect(yield* findingsIn(repo)).toEqual([]);
        }),
      );
    });

    describe("scans", () => {
      const broken = "[[gone]]";
      const elsewhere = {
        ".agents/skills/tdd/SKILL.md": broken,
        "README.md": broken,
        "docs/A.md": broken,
        "packages/a/B.md": broken,
        "packages/a/ai-docs/C.md": broken,
        "packages/a/ai-docs/+router.md": broken,
        "work/finance/E.md": broken,
        "work/finance/_tmp/F.md": broken,
        "work/finance/_outbox/G.md": broken,
      };

      it.effect("ai-docs/, and in work/ what areas share and each area's _ai-docs/, alone", () =>
        Effect.gen(function* () {
          const others = {
            ...elsewhere,
            "work/GLOSSARY.md": broken,
            "work/_adrs/0001-a.md": broken,
            "work/finance/_ai-docs/D.md": broken,
          };
          const repo = yield* withDocs({ "A.md": broken, "sub/B.md": broken }, { others });
          const found = yield* findingsIn(repo);
          expect(found.map((line) => line.replace(/: .*$/, ""))).toEqual(
            [
              "ai-docs/A.md",
              "ai-docs/sub/B.md",
              "work/GLOSSARY.md",
              "work/_adrs/0001-a.md",
              "work/finance/_ai-docs/D.md",
            ].map((file) => `[${file}]`),
          );
        }),
      );

      it.effect("nothing in a Repo with neither ai-docs/ nor work/", () =>
        Effect.gen(function* () {
          const { "work/finance/E.md": _e, "work/finance/_tmp/F.md": _f, ...rest } = elsewhere;
          const { "work/finance/_outbox/G.md": _g, ...others } = rest;
          const repo = yield* withDocs({}, { others });
          expect(yield* findingsIn(repo)).toEqual([]);
        }),
      );

      it.effect("nothing, and runs no git, in a Repo with no ai-docs/ or work/", () =>
        Effect.gen(function* () {
          // Not a git repository, where git would fail.
          const { run } = yield* repoOnRealDisk({ "packages/a/ai-docs/A.md": broken });
          expect((yield* run(["ai-doc", "check"])).code).toBe(0);
        }),
      );

      it.effect("only Markdown files that are still there", () =>
        Effect.gen(function* () {
          const repo = yield* withDocs({ "A.md": broken, "a.ts": broken, "gone.txt": broken });
          yield* repo.draft.remove("/repo/ai-docs/A.md");
          expect(yield* findingsIn(repo)).toEqual([]);
        }),
      );
    });

    it.effect("takes no --fix", () =>
      Effect.gen(function* () {
        const repo = yield* withDocs({});
        const outcome = yield* run(repo, ["ai-doc", "check", "--fix"]);
        expect(outcome.code).toBe(1);
        expect(outcome.stderr).toContain("--fix");
      }),
    );
  });

  describe("md check", () => {
    const findingsIn = (repo: InMemory) => findingsOf(repo, ["md", "check"]);

    it.effect("finding nothing exits 0 and says how many files it checked", () =>
      Effect.gen(function* () {
        const repo = yield* withDocs(
          { "A.md": "[r](../README.md)\n" },
          { others: { "README.md": "" } },
        );
        const outcome = yield* run(repo, ["md", "check"]);
        expect(outcome.code).toBe(0);
        expect(outcome.stdout).toBe("[pass] All 2 Markdown files have no broken links");
        expect(outcome.stderr).toBe("");
      }),
    );

    it.effect("--json gives the Result", () =>
      Effect.gen(function* () {
        const repo = yield* withDocs({ "A.md": "# A\n" });
        const outcome = yield* run(repo, ["md", "check", "--json"]);
        expect(outcome.code).toBe(0);
        expect(JSON.parse(outcome.stdout)).toEqual({ checked: 1 });
      }),
    );

    it.effect("fails listing each broken link and image, and what to do about it", () =>
      Effect.gen(function* () {
        const repo = yield* withDocs({
          "A.md": "See [modules](./MODULE.md#names).\n",
          "B.md": "![flow](./flow.png)\n",
        });
        const outcome = yield* run(repo, ["md", "check"]);
        expect(outcome.code).toBe(1);
        expect(outcome.stdout).toBe("");
        expect(outcome.stderr).toContain(
          [
            "ERROR",
            "  [ai-docs/A.md]: links to ./MODULE.md#names, which doesn't exist",
            "    point it at a file that exists, or remove it",
            "  [ai-docs/B.md]: shows the image ./flow.png, which doesn't exist",
            "    point it at a file that exists, or remove it",
            "  rk md check: 2 problems found",
          ].join("\n"),
        );
      }),
    );

    it.effect("leaves skill names and routers to ai-doc check", () =>
      Effect.gen(function* () {
        const others = { ".agents/skills/tdd/SKILL.md": "", "README.md": "[[gone]]" };
        const repo = yield* withDocs({ "+router.md": "[[gone]]", "A.md": "" }, { others });
        expect(yield* findingsIn(repo)).toEqual([]);
      }),
    );

    it.effect.each([
      { in: "a heading", text: "# [x](./gone.md)" },
      { in: "emphasis", text: "**_[x](./gone.md)_**" },
      { in: "a nested list", text: "- a\n  - [x](./gone.md)" },
      { in: "a quote", text: "> [x](./gone.md)" },
      { in: "a table", text: "| a |\n| - |\n| [x](./gone.md) |" },
      { in: "a title", text: '[x](./gone.md "Gone")' },
      { in: "frontmatter's file", text: "---\nname: a\n---\n\n[x](./gone.md)" },
      { in: "a link, twice", text: "[x](./gone.md) [y](./gone.md)" },
    ])("finds a broken link in $in, once", ({ text }) =>
      Effect.gen(function* () {
        const repo = yield* withDocs({ "A.md": text });
        expect(yield* findingsIn(repo)).toEqual([
          "[ai-docs/A.md]: links to ./gone.md, which doesn't exist",
        ]);
      }),
    );

    it.effect("fails when the disk won't say whether a link leads anywhere", () =>
      Effect.gen(function* () {
        const { failNextOnDisk, repo } = yield* inMemory({
          files: { ...TestRepo.EMPTY, [`${root}/A.md`]: "[x](./B.md)" },
        });
        yield* failNextOnDisk({ path: `${root}/B.md`, reason: "PermissionDenied" });
        const outcome = yield* run(repo, ["md", "check"]);
        expect(outcome.code).toBe(1);
        expect(outcome.stderr).toContain("ERROR\n  Failed to stat B.md: ");
      }),
    );

    it.effect("leaves out what git has of a folder that is now a file", () =>
      Effect.gen(function* () {
        const {
          at,
          dir,
          fs,
          run: runOn,
        } = yield* repoOnRealDisk({
          "README.md": "",
          "docs/a.md": "",
        });
        yield* gitInit(dir);
        yield* git(dir, "add", "--all");
        yield* fs.remove(at("docs"), { recursive: true });
        yield* fs.writeFileString(at("docs"), "");
        const outcome = yield* runOn(["md", "check"]);
        expect(outcome.stderr).toBe("");
        expect(outcome.stdout).toBe("[pass] 1 Markdown file has no broken links");
      }),
    );

    it.effect.each([
      { path: "through a file", text: "[x](./README.md/a.md)", says: "links to ./README.md/a.md" },
      { path: "with a NUL in it", text: "[x](./a%00b.md)", says: "links to ./a%00b.md" },
      { path: "with one, to an image", text: "![x](./%00.png)", says: "shows the image ./%00.png" },
    ])("finds a link to a path nothing can be at: $path", ({ text, says }) =>
      Effect.gen(function* () {
        const repo = yield* withDocs({}, { others: { "README.md": text } });
        expect(yield* findingsIn(repo)).toEqual([`[README.md]: ${says}, which doesn't exist`]);
      }),
    );

    it.effect.each([
      { to: "a file beside it", text: "[x](./B.md) [x](B.md)" },
      { to: "a file elsewhere in the Repo", text: "[x](../package.json)" },
      { to: "a folder, with a slash and without", text: "[x](./_adrs/) [x](./_adrs)" },
      { to: "a heading in a file", text: "[x](./B.md#part)" },
      { to: "a heading alone", text: "[x](#part)" },
      { to: "a path with a space", text: "[x](./my%20file.md) [x](<./my file.md>)" },
      { to: "a path with a stray %", text: "[x](./100%.md)" },
      { to: "a file git ignores", text: "[x](./_tmp/draft.md)" },
      {
        to: "the web",
        text: "[x](https://a.dev/b.md) [x](//a.dev/b.md) <https://a.dev> https://a.dev",
      },
      { to: "another scheme", text: "[x](mailto:a@b.dev) [x](zed://file/gone.md)" },
      { to: "a file, in inline code", text: "`[x](./gone.md)` `![x](./gone.png)`" },
      { to: "a file, in a code block", text: "```md\n[x](./gone.md)\n```\n\n    [x](./gone.md)" },
      { to: "a file, in a comment", text: "<!-- [x](./gone.md) -->" },
    ])("takes a link to $to", ({ text }) =>
      Effect.gen(function* () {
        const repo = yield* withDocs(
          {
            "A.md": text,
            "B.md": "",
            "my file.md": "",
            "100%.md": "",
            "Q.md": "[x](./B.md?raw=true) [x](./B.md?plain=1#L3)",
            "_adrs/0001-a.md": "",
            "_tmp/draft.md": "[x](./gone.md)",
          },
          { others: { ".gitignore": "_tmp/\n" } },
        );
        expect(yield* findingsIn(repo)).toEqual([]);
      }),
    );

    it.effect("finds a link that leads out of the Repo, whether or not it leads to a file", () =>
      Effect.gen(function* () {
        const repo = yield* withDocs({ "A.md": "[x](../../out.md) [x](/../out.md) [x](../)" });
        yield* repo.draft.writeFileString("/out.md", "");
        expect(yield* findingsIn(repo)).toEqual([
          "[ai-docs/A.md]: links to ../../out.md, which is outside the repo",
          "[ai-docs/A.md]: links to /../out.md, which is outside the repo",
        ]);
      }),
    );

    it.effect("follows a link that starts with / from the Repo's root, as GitHub does", () =>
      Effect.gen(function* () {
        const repo = yield* withDocs({ "A.md": "[x](/ai-docs/B.md) [x](/B.md)", "B.md": "" });
        expect(yield* findingsIn(repo)).toEqual([
          "[ai-docs/A.md]: links to /B.md, which doesn't exist",
        ]);
      }),
    );

    describe("a Markdown file a public package ships", () => {
      /** A Repo with `packages/a`, of this manifest, whose `file` says `text`. */
      const withFile = (options: {
        readonly file: string;
        readonly text: string;
        readonly json: object;
      }) =>
        withDocs(
          { "A.md": "" },
          {
            others: {
              "packages/a/package.json": JSON.stringify({ name: "@acme/a", ...options.json }),
              "packages/a/src/a.ts": "",
              "packages/a/test/a.test.ts": "",
              [`packages/a/${options.file}`]: options.text,
            },
          },
        );
      const files = ["src/", "docs/"];

      it.effect.each([
        { name: "its README, whatever files says", file: "README.md" },
        { name: "one files lists", file: "docs/GUIDE.md", up: "../" },
      ])("is held to what ships: $name", ({ file, up = "./" }) =>
        Effect.gen(function* () {
          const text = `[x](${up}src/a.ts) [x](${up}test/a.test.ts) [x](${up}../../ai-docs/A.md) [x](/packages/a/src/a.ts)`;
          const repo = yield* withFile({ file, text, json: { files } });
          expect(yield* findingsIn(repo)).toEqual([
            `[packages/a/${file}]: links to ${up}test/a.test.ts, which the package doesn't ship`,
            `[packages/a/${file}]: links to ${up}../../ai-docs/A.md, which is outside the package`,
            `[packages/a/${file}]: links to /packages/a/src/a.ts, which starts from the repo's root, and the package ships without it`,
          ]);
        }),
      );

      it.effect.each([
        { name: "a private package's README", file: "README.md", json: { private: true, files } },
        { name: "one a public package doesn't ship", file: "NOTES.md", json: { files } },
        { name: "docs for agents it doesn't ship", file: "ai-docs/A.md", json: { files } },
      ])("isn't $name, which may link anywhere in the Repo", ({ file, json }) =>
        Effect.gen(function* () {
          const up = "../".repeat(file.split("/").length - 1);
          const text = `[x](./${up}test/a.test.ts) [x](${up}../../ai-docs/A.md)`;
          const repo = yield* withFile({ file, text, json });
          expect(yield* findingsIn(repo)).toEqual([]);
        }),
      );

      it.effect("finds what leaves the package, there or not, and a folder it doesn't ship", () =>
        Effect.gen(function* () {
          const text = "[x](../../gone.md) ![x](../../ai-docs/A.md) [x](./test/)";
          const repo = yield* withFile({ file: "README.md", text, json: { files } });
          expect(yield* findingsIn(repo)).toEqual([
            "[packages/a/README.md]: links to ../../gone.md, which is outside the package",
            "[packages/a/README.md]: links to ./test/, which the package doesn't ship",
            "[packages/a/README.md]: shows the image ../../ai-docs/A.md, which is outside the package",
          ]);
        }),
      );

      it.effect("says how to fix a link that would break once installed", () =>
        Effect.gen(function* () {
          const text = "[x](../../gone.md) [x](./test/)";
          const repo = yield* withFile({ file: "README.md", text, json: { files } });
          const { stderr } = yield* run(repo, ["md", "check"]);
          expect(stderr).toContain(
            "which is outside the package\n    point it at a file in the package, which is all that ships, or remove it",
          );
          expect(stderr).toContain(
            "which the package doesn't ship\n    point it at a file its files field lists, or add the file there",
          );
        }),
      );

      it.effect(
        "may link to what files lists, a folder with a file it lists, a heading, and what npm always ships",
        () =>
          Effect.gen(function* () {
            const repo = yield* withDocs(
              {},
              {
                others: {
                  "packages/a/package.json": JSON.stringify({
                    name: "@acme/a",
                    files: ["./src/**/*.ts", "docs/"],
                  }),
                  "packages/a/README.md": "",
                  "packages/a/LICENSE": "",
                  "packages/a/src/a.ts": "",
                  "packages/a/docs/B.md": "",
                  "packages/a/docs/A.md":
                    "[x](../src/a.ts) [x](../src/) [x](./) [x](../) [x](./B.md#part) [x](#part) [x](../README.md) [x](../LICENSE) [x](../package.json)",
                },
              },
            );
            expect(yield* findingsIn(repo)).toEqual([]);
          }),
      );

      it.effect("may link to any file in a package with no files field", () =>
        Effect.gen(function* () {
          const repo = yield* withFile({
            file: "README.md",
            text: "[x](./test/a.test.ts)",
            json: {},
          });
          expect(yield* findingsIn(repo)).toEqual([]);
        }),
      );

      it.effect("is held to its own package, in one that sits in another's folder", () =>
        Effect.gen(function* () {
          const text = "[x](../src/a.ts)";
          const repo = yield* withDocs(
            {},
            {
              others: {
                "packages/a/package.json": JSON.stringify({ name: "@repo/a", private: true }),
                "packages/a/src/a.ts": "",
                "packages/a/README.md": "[x](../../package.json)",
                "packages/a/b/package.json": JSON.stringify({ name: "@acme/b", files }),
                "packages/a/b/README.md": text,
              },
            },
          );
          expect(yield* findingsIn(repo)).toEqual([
            "[packages/a/b/README.md]: links to ../src/a.ts, which is outside the package",
          ]);
        }),
      );

      it.effect("isn't a fixture's, whose manifest is no package of the Repo", () =>
        Effect.gen(function* () {
          const { at, dir, fs, run } = yield* repoOnRealDisk({
            "packages/a/package.json": JSON.stringify({ name: "@acme/a", files }),
            "packages/a/test/a.test.ts": "",
            "packages/a/test/fixtures/b/README.md": "[x](../../a.test.ts)",
          });
          // Written after, so the Toolchain doesn't list it as a package.
          yield* fs.writeFileString(at("packages/a/test/fixtures/b/package.json"), '{"name":"b"}');
          yield* gitInit(dir);
          const outcome = yield* run(["md", "check"]);
          expect({ code: outcome.code, stderr: outcome.stderr }).toEqual({ code: 0, stderr: "" });
        }),
      );
    });

    describe("scans", () => {
      const broken = "[x](./gone.md)";

      it.effect("every Markdown file but those in the skill folders and node_modules", () =>
        Effect.gen(function* () {
          const read = [
            "README.md",
            "ai-docs/A.md",
            "docs/deep/B.md",
            "packages/a/README.md",
            "work/finance/C.md",
          ];
          const skipped = [
            ".agents/skills/tdd/SKILL.md",
            ".claude/skills/tdd/SKILL.md",
            "docs/node_modules/x/README.md",
            "docs/not-markdown.txt",
            "node_modules/x/README.md",
          ];
          const others = Object.fromEntries([...read, ...skipped].map((file) => [file, broken]));
          const repo = yield* withDocs({}, { others });
          const found = yield* findingsIn(repo);
          expect(found.map((line) => line.replace(/: .*$/, ""))).toEqual(
            read.map((file) => `[${file}]`),
          );
        }),
      );

      it.effect("a Repo with no ai-docs/, packages/ or work/", () =>
        Effect.gen(function* () {
          const { dir, run } = yield* repoOnRealDisk({ "README.md": broken });
          yield* gitInit(dir);
          const outcome = yield* run(["md", "check"]);
          expect(outcome.code).toBe(1);
          expect(problemsIn(outcome.stderr)).toHaveLength(1);
        }),
      );

      it.effect(
        "what git has and what isn't added yet, but nothing it ignores or only has a record of",
        () =>
          Effect.gen(function* () {
            const { at, dir, fs, run } = yield* repoOnRealDisk({
              ".gitignore": "ai-docs/_tmp/*\n!ai-docs/_tmp/.gitkeep\n",
              "ai-docs/added.md": broken,
              "ai-docs/deleted.md": broken,
              "ai-docs/new é.md": broken,
              "ai-docs/_tmp/.gitkeep": "",
              "ai-docs/_tmp/draft.md": broken,
            });
            yield* gitInit(dir);
            yield* git(dir, "add", "ai-docs/added.md", "ai-docs/deleted.md");
            yield* fs.remove(at("ai-docs/deleted.md"));
            const outcome = yield* run(["md", "check"]);
            // Where each Finding is: their words are checked in the tests about them.
            const where = problemsIn(outcome.stderr).map((line) => line.replace(/\]: .*$/, "]"));
            expect(where).toEqual(["  [ai-docs/added.md]", "  [ai-docs/new é.md]"]);
          }),
      );

      it.effect("only Markdown files that are still there", () =>
        Effect.gen(function* () {
          const repo = yield* withDocs({ "A.md": broken, "a.ts": broken, "gone.txt": broken });
          yield* repo.draft.remove("/repo/ai-docs/A.md");
          expect(yield* findingsIn(repo)).toEqual([]);
        }),
      );
    });

    it.effect("takes no --fix", () =>
      Effect.gen(function* () {
        const repo = yield* withDocs({});
        const outcome = yield* run(repo, ["md", "check", "--fix"]);
        expect(outcome.code).toBe(1);
        expect(outcome.stderr).toContain("--fix");
      }),
    );
  });

  describe("lint check", () => {
    /** Each Finding's first line in a Repo holding `files`, each by its path from the root. */
    const findingsIn = (files: Readonly<Record<string, string>>) =>
      Effect.flatMap(withDocs({}, { others: files }), (repo) =>
        findingsOf(repo, ["lint", "check"]),
      );
    const blanket = "/* oxlint-disable */";

    it.effect("finding nothing exits 0 and says how many files it checked", () =>
      Effect.gen(function* () {
        const others = { "a.ts": "export {};\n", "b.ts": "", "README.md": blanket };
        const outcome = yield* run(yield* withDocs({}, { others }), ["lint", "check"]);
        expect(outcome.code).toBe(0);
        expect(outcome.stdout).toBe("[pass] All 2 source files name each lint rule they turn off");
        expect(outcome.stderr).toBe("");
      }),
    );

    it.effect("in a Repo with no source files, exits 0 and says so", () =>
      Effect.gen(function* () {
        const repo = yield* withDocs({}, { others: { "README.md": blanket } });
        const outcome = yield* run(repo, ["lint", "check"]);
        expect(outcome.code).toBe(0);
        expect(outcome.stdout).toBe("[pass] No source files to check");
      }),
    );

    it.effect("passes over a submodule named as a source file is", () =>
      Effect.gen(function* () {
        const { dir, run } = yield* repoOnRealDisk({ "vendor/three.js/README.md": "" });
        yield* gitInit(dir);
        yield* gitInside(dir, "vendor/three.js");
        yield* git(dir, "add", "vendor/three.js");
        const outcome = yield* run(["lint", "check"]);
        expect(outcome.code).toBe(0);
        expect(outcome.stdout).toBe("[pass] No source files to check");
      }),
    );

    it.effect("--json gives the Result", () =>
      Effect.gen(function* () {
        const repo = yield* withDocs({}, { others: { "a.ts": "" } });
        const outcome = yield* run(repo, ["lint", "check", "--json"]);
        expect(outcome.code).toBe(0);
        expect(JSON.parse(outcome.stdout)).toEqual({ checked: 1 });
      }),
    );

    it.effect("fails listing each comment, where it is, and what to do about it", () =>
      Effect.gen(function* () {
        const others = {
          "a.ts": `const a = 1;\n  ${blanket}\n`,
          "b.ts": "/* oxlint-disable camocado/disable-reasons */\n",
        };
        const outcome = yield* run(yield* withDocs({}, { others }), ["lint", "check"]);
        expect(outcome.code).toBe(1);
        expect(outcome.stdout).toBe("");
        expect(outcome.stderr).toContain(
          [
            "ERROR",
            "  [a.ts:2:3]: oxlint-disable names no rule, so it turns off every one",
            "    name each rule it is for, and say why after --: oxlint-disable <rule> -- <reason>",
            "  [b.ts:1:1]: oxlint-disable turns off camocado/disable-reasons, which asks each such comment for its reason",
            "    remove camocado/disable-reasons from it, and say why after -- in each comment that turns a rule off",
            "  rk lint check: 2 problems found",
          ].join("\n"),
        );
      }),
    );

    // Each is one oxlint obeys: run on it, `vp lint` reports nothing the comment covers.
    it.effect.each([
      { comment: "/* oxlint-disable -- a reason */", problem: "names no rule" },
      { comment: "/* oxlint-disable - a reason */", problem: "names no rule" },
      { comment: "/*oxlint-disable*/", problem: "names no rule" },
      { comment: "/* oxlint-disable\n*/", problem: "names no rule" },
      { comment: "// oxlint-disable", problem: "names no rule" },
      { comment: "/* eslint-disable */", problem: "names no rule" },
      { comment: "debugger; // oxlint-disable-line", problem: "names no rule" },
      { comment: "debugger; // oxlint-disable-line -- a reason", problem: "names no rule" },
      { comment: "// oxlint-disable-next-line -- a reason", problem: "names no rule" },
      {
        comment: "debugger; // oxlint-disable-line camocado/disable-reasons -- a reason",
        problem: "turns off camocado/disable-reasons",
      },
      {
        comment: "/* oxlint-disable no-console, camocado/disable-reasons -- a reason */",
        problem: "turns off camocado/disable-reasons",
      },
      { comment: "const a = `${1 /* oxlint-disable */}`;", problem: "names no rule" },
      { comment: "const a = /[/*]/; /* oxlint-disable */", problem: "names no rule" },
      {
        comment: "/* oxlint-disable no-console camocado/disable-reasons */",
        problem: "turns off camocado/disable-reasons",
      },
      {
        comment: "/* oxlint-disable camocado/disable-reasons-- a reason */",
        problem: "turns off camocado/disable-reasons",
      },
      {
        comment: "const a = b! / 2; /* oxlint-disable */ const c = 1 / 4;",
        problem: "names no rule",
      },
    ])("reports `$comment`", ({ comment, problem }) =>
      Effect.gen(function* () {
        expect(yield* findingsIn({ "a.ts": `${comment}\ndebugger;\n` })).toEqual([
          expect.stringContaining(problem),
        ]);
      }),
    );

    it.effect.each([
      { code: "/* oxlint-disable no-console -- a CLI prints */" },
      { code: "// oxlint-disable-next-line no-console, no-debugger -- a reason" },
      // Whether there is a reason is the lint rule's to say.
      { code: "/* oxlint-disable no-console */" },
      { code: "/* oxlint-disable no-console -- not camocado/disable-reasons */" },
      { code: "/* oxlint-enable */" },
      { code: "/* oxlint-disable no-console - not camocado/disable-reasons */" },
      // oxlint reads none of these as turning a rule off.
      { code: "/* oxlint-disable -no-console */" },
      { code: "/** oxlint-disable */" },
      { code: "// The oxlint-disable comments here say why." },
      { code: 'const a = "/* oxlint-disable */";' },
      { code: "const a = `\n/* oxlint-disable */\n`;" },
      { code: "const a = /[/*] oxlint-disable *\\//;" },
    ])("leaves `$code` alone", ({ code }) =>
      Effect.gen(function* () {
        expect(yield* findingsIn({ "a.ts": `${code}\n` })).toEqual([]);
      }),
    );

    it.effect("without vite-plus installed, says so and checks nothing", () =>
      Effect.gen(function* () {
        const { dir, run } = yield* repoOnRealDisk({ "a.ts": blanket });
        yield* gitInit(dir);
        const outcome = yield* run(["lint", "check"]);
        expect(outcome.code).toBe(1);
        expect(problemsIn(outcome.stderr)).toEqual([
          "  [package.json]: vite-plus, whose parser reads the source files, isn't installed, or is too old",
        ]);
      }),
    );

    it.effect("reads JSX, where text is no comment", () =>
      Effect.gen(function* () {
        const found = yield* findingsIn({
          "a.tsx": "const a = <p>it's /* oxlint-disable */</p>;\n",
          "b.tsx": "const b = <p>it's {/* oxlint-disable */}</p>;\n",
          "d.js": "const d = <p>it's</p>;\n/* oxlint-disable */\n",
          "e.cjs": "const e = <p>it's</p>;\nreturn; /* oxlint-disable */\n",
          "c.tsx": "const c = <T,>(x: T) => x;\n/* oxlint-disable */\n",
        });
        expect(found.map((line) => line.replace(/: .*$/, ""))).toEqual([
          "[b.tsx:1:20]",
          "[c.tsx:2:1]",
          "[d.js:2:1]",
          "[e.cjs:2:9]",
        ]);
      }),
    );

    it.effect("reads every source file but those in the skill folders and node_modules", () =>
      Effect.gen(function* () {
        const read = ["a.cjs", "a.cts", "a.js", "a.jsx", "a.mjs", "a.mts", "apps/web/src/a.tsx"];
        const skipped = [
          ".agents/skills/tdd/a.ts",
          ".claude/skills/tdd/a.ts",
          "a.txt",
          "node_modules/x/a.js",
        ];
        const files = Object.fromEntries([...read, ...skipped].map((file) => [file, blanket]));
        const found = yield* findingsIn(files);
        expect(found.map((line) => line.replace(/:1:1\]: .*$/, "]"))).toEqual(
          read.map((file) => `[${file}]`),
        );
      }),
    );
  });

  describe("ai-doc clean", () => {
    /** A Repo on the real disk holding `files`, each by its path from the root. */
    const repoInTempFolder = (files: ReadonlyArray<string>) =>
      Effect.map(
        repoOnRealDisk(Object.fromEntries(files.map((file) => [file, "text"]))),
        (repo) => ({
          ...repo,
          /** Run `rk ai-doc clean` in it. */
          clean: (args: ReadonlyArray<string>, machine: Machine = {}) =>
            repo.run(["ai-doc", "clean", ...args], machine),
        }),
      );

    const FILES = [
      "ai-docs/+router.md",
      "ai-docs/_inbox/.gitkeep",
      "ai-docs/_inbox/in.md",
      "ai-docs/_outbox/.gitkeep",
      "ai-docs/_outbox/out.md",
      "ai-docs/_tmp/.gitkeep",
      "ai-docs/_tmp/tmp.md",
      "work/+router.md",
      "work/finance/totals.csv",
      "work/finance/_inbox/in.csv",
      "work/finance/_outbox/out.csv",
      "work/finance/_tmp/.gitkeep",
      "work/finance/_tmp/tmp.csv",
      "work/prose/_inbox/in.txt",
      "work/prose/_outbox/out.txt",
      "work/prose/_tmp/tmp.txt",
    ];
    const INBOX = [
      "ai-docs/_inbox/in.md",
      "work/finance/_inbox/in.csv",
      "work/prose/_inbox/in.txt",
    ];
    const OUTBOX = [
      "ai-docs/_outbox/out.md",
      "work/finance/_outbox/out.csv",
      "work/prose/_outbox/out.txt",
    ];
    const TMP = ["ai-docs/_tmp/tmp.md", "work/finance/_tmp/tmp.csv", "work/prose/_tmp/tmp.txt"];

    it.effect.each([
      { flags: ["--inbox"], deletes: INBOX },
      { flags: ["--outbox"], deletes: OUTBOX },
      { flags: ["--tmp"], deletes: TMP },
      { flags: ["--inbox", "--outbox"], deletes: [...INBOX, ...OUTBOX] },
      { flags: ["--all"], deletes: [...INBOX, ...OUTBOX, ...TMP] },
      { flags: ["--all", "--no-tmp"], deletes: [...INBOX, ...OUTBOX] },
    ])(
      "$flags --auto-confirm clears those folders in ai-docs and each area, and no other file",
      ({ flags, deletes }) =>
        Effect.gen(function* () {
          const { at, clean, fs } = yield* repoInTempFolder(FILES);
          const outcome = yield* clean([...flags, "--auto-confirm"]);
          expect(outcome.code).toBe(0);
          const gone = yield* Effect.filter(FILES, (file) =>
            Effect.map(fs.exists(at(file)), (exists) => !exists),
          );
          expect(gone.toSorted()).toEqual(deletes.toSorted());
          expect(outcome.stdout.split("\n").toSorted()).toEqual(
            deletes.map((file) => `[removed] ${file}`).toSorted(),
          );
          expect(outcome.stderr).toBe("");
        }),
    );

    it.effect.each([
      { flag: "--inbox", deletes: ["ai-docs/_inbox/in.md"] },
      { flag: "--outbox", deletes: ["ai-docs/_outbox/out.md"] },
      { flag: "--tmp", deletes: ["ai-docs/_tmp/tmp.md"] },
      {
        flag: "--all",
        deletes: ["ai-docs/_inbox/in.md", "ai-docs/_outbox/out.md", "ai-docs/_tmp/tmp.md"],
      },
    ])("$flag clears ai-docs with no work/, and with no area in it", ({ flag, deletes }) =>
      Effect.gen(function* () {
        const inAiDocs = FILES.filter((file) => file.startsWith("ai-docs/"));
        const lines = deletes.map((file) => `[removed] ${file}`);
        const without = yield* repoInTempFolder(inAiDocs);
        const first = yield* without.clean([flag, "--auto-confirm"]);
        expect(first.code).toBe(0);
        expect(first.stdout.split("\n")).toEqual(lines);
        const empty = yield* repoInTempFolder([...inAiDocs, "work/+router.md"]);
        const second = yield* empty.clean([flag, "--auto-confirm"]);
        expect(second.code).toBe(0);
        expect(second.stdout.split("\n")).toEqual(lines);
      }),
    );

    it.effect("a file added while it asks was never listed, so a yes deletes nothing", () =>
      Effect.gen(function* () {
        const { at, clean, fs, left } = yield* repoInTempFolder(["ai-docs/_tmp/a/b.md"]);
        const whileAsked = Effect.orDie(fs.writeFileString(at("ai-docs/_tmp/a/late.md"), "text"));
        const outcome = yield* clean(["--tmp"], { terminal: answer("yes"), whileAsked });
        expect(outcome.code).toBe(1);
        expect(outcome.stderr).toContain("changed while this ran, so nothing was deleted");
        expect(outcome.stdout).toBe("");
        expect(yield* left("ai-docs")).toEqual(["_tmp", "_tmp/a", "_tmp/a/b.md", "_tmp/a/late.md"]);
      }),
    );

    it.effect("clears subfolders too, and leaves the folder with its own .gitkeep", () =>
      Effect.gen(function* () {
        const { at, clean, fs, left } = yield* repoInTempFolder([
          "ai-docs/_tmp/.gitkeep",
          "ai-docs/_tmp/a/.gitkeep",
          "ai-docs/_tmp/a/b/c.md",
          "ai-docs/_outbox/only.md",
        ]);
        yield* fs.makeDirectory(at("ai-docs/_tmp/empty"));
        const outcome = yield* clean(["--all", "--auto-confirm"]);
        expect(outcome.code).toBe(0);
        expect(outcome.stdout.split("\n")).toEqual([
          "[removed] ai-docs/_outbox/only.md",
          "[removed] ai-docs/_tmp/a/.gitkeep",
          "[removed] ai-docs/_tmp/a/b/c.md",
          "[removed] ai-docs/_tmp/empty",
        ]);
        expect(yield* left("ai-docs")).toEqual(["_outbox", "_tmp", "_tmp/.gitkeep"]);
      }),
    );

    it.effect("at a terminal, lists every file, and deletes them once yes is typed", () =>
      Effect.gen(function* () {
        const { at, clean, fs, left } = yield* repoInTempFolder([
          "ai-docs/_tmp/a/b.md",
          "work/finance/_tmp/totals.csv",
        ]);
        yield* fs.makeDirectory(at("ai-docs/_tmp/empty"));
        const outcome = yield* clean(["--tmp"], { terminal: answer("yes") });
        expect(outcome.code).toBe(0);
        expect(outcome.stderr).toContain(
          [
            "These files will be deleted. Git may not track them, so you may not be able to bring them back:",
            "  ai-docs/_tmp/a/b.md",
            "  work/finance/_tmp/totals.csv",
            "  ai-docs/_tmp/empty/",
          ].join("\n"),
        );
        expect(yield* left("ai-docs")).toEqual(["_tmp"]);
        expect(yield* left("work")).toEqual(["finance", "finance/_tmp"]);
      }),
    );

    it.effect("at a terminal, answered no, deletes nothing and says so", () =>
      Effect.gen(function* () {
        const { clean, left } = yield* repoInTempFolder(["ai-docs/_tmp/a.md"]);
        const outcome = yield* clean(["--tmp"], { terminal: answer("no") });
        expect(outcome.code).toBe(0);
        expect(outcome.stdout).toContain("[aborted]");
        expect(yield* left("ai-docs")).toEqual(["_tmp", "_tmp/a.md"]);
      }),
    );

    it.effect.each([
      { typed: "y", keys: answer("y") },
      { typed: "YES", keys: answer("YES") },
      { typed: "nothing", keys: ENTER },
    ])("at a terminal, $typed is not a yes: it asks again, and deletes nothing", ({ keys }) =>
      Effect.gen(function* () {
        const { clean, left } = yield* repoInTempFolder(["ai-docs/_tmp/a.md"]);
        // The input ends while it still asks, which is a quit.
        expect((yield* clean(["--tmp"], { terminal: keys })).code).toBe(130);
        expect(yield* left("ai-docs")).toEqual(["_tmp", "_tmp/a.md"]);
      }),
    );

    it.effect.each([
      { how: "without a terminal", args: [], machine: {} },
      { how: "under --no-input", args: ["--no-input"], machine: { terminal: Effect.void } },
    ])("$how, fails with the command to run, and deletes nothing", ({ args, machine }) =>
      Effect.gen(function* () {
        const { clean, left } = yield* repoInTempFolder(["ai-docs/_tmp/a.md"]);
        const outcome = yield* clean(["--tmp", ...args], machine);
        expect(outcome.code).toBe(1);
        expect(outcome.stderr).toContain(
          ["rk ai-doc clean --tmp", ...args, "--auto-confirm"].join(" "),
        );
        expect(outcome.stdout).toBe("");
        expect(yield* left("ai-docs")).toEqual(["_tmp", "_tmp/a.md"]);
      }),
    );

    it.effect("--no-input --auto-confirm deletes", () =>
      Effect.gen(function* () {
        const { clean, left } = yield* repoInTempFolder(["ai-docs/_tmp/a.md"]);
        expect((yield* clean(["--tmp", "--no-input", "--auto-confirm"])).code).toBe(0);
        expect(yield* left("ai-docs")).toEqual(["_tmp"]);
      }),
    );

    it.effect("--dry-run lists the files without a terminal, and deletes nothing", () =>
      Effect.gen(function* () {
        const { clean, left } = yield* repoInTempFolder([
          "ai-docs/_tmp/a/b.md",
          "ai-docs/_tmp/c.md",
        ]);
        const outcome = yield* clean(["--all", "--dry-run"]);
        expect(outcome.code).toBe(0);
        expect(wouldDo(outcome.stdout)).toEqual([
          "  remove ai-docs/_tmp/a/b.md",
          "  remove ai-docs/_tmp/c.md",
        ]);
        expect(yield* left("ai-docs")).toEqual(["_tmp", "_tmp/a", "_tmp/a/b.md", "_tmp/c.md"]);
      }),
    );

    it.effect("--json gives every file, absolute, beside the changes", () =>
      Effect.gen(function* () {
        const { at, clean, fs } = yield* repoInTempFolder(["ai-docs/_tmp/a/b.md"]);
        yield* fs.makeDirectory(at("ai-docs/_tmp/empty"));
        const outcome = yield* clean(["--tmp", "--auto-confirm", "--json"]);
        expect(outcome.code).toBe(0);
        expect(JSON.parse(outcome.stdout)).toEqual({
          _tag: "Cleaned",
          dryRun: false,
          changes: [
            { _tag: "Remove", path: at("ai-docs/_tmp/a") },
            { _tag: "Remove", path: at("ai-docs/_tmp/empty") },
          ],
          runs: [],
          userRuns: [],
          files: [at("ai-docs/_tmp/a/b.md")],
          emptyFolders: [at("ai-docs/_tmp/empty")],
        });
      }),
    );

    it.effect.each([
      { args: [] },
      { args: ["--auto-confirm"] },
      { args: ["--dry-run"] },
      { args: ["--no-tmp"] },
    ])("$args choose no folder: fails naming the four flags, and deletes nothing", ({ args }) =>
      Effect.gen(function* () {
        const { clean, left } = yield* repoInTempFolder(["ai-docs/_tmp/a.md"]);
        const outcome = yield* clean(args);
        expect(outcome.code).toBe(1);
        expect(outcome.stderr).toContain("--inbox, --outbox, --tmp or --all");
        expect(outcome.stdout).toBe("");
        expect(yield* left("ai-docs")).toEqual(["_tmp", "_tmp/a.md"]);
      }),
    );

    it.effect.each([
      { holding: "only .gitkeep files", files: ["ai-docs/_tmp/.gitkeep", "work/a/_tmp/.gitkeep"] },
      { holding: "no such folder", files: ["ai-docs/+router.md"] },
      { holding: "no ai-docs and no work", files: [] },
    ])("with $holding, says there is nothing to delete, asks nothing and exits 0", ({ files }) =>
      Effect.gen(function* () {
        const { clean } = yield* repoInTempFolder(files);
        const outcome = yield* clean(["--all"]);
        expect(outcome.code).toBe(0);
        expect(outcome.stdout).toBe("[unchanged] nothing to delete");
        expect(outcome.stderr).toBe("");
      }),
    );

    it.effect("deletes a symlink, and leaves what it leads to", () =>
      Effect.gen(function* () {
        const { at, clean, fs, left } = yield* repoInTempFolder([
          "ai-docs/_tmp/a/b.md",
          "kept/file.md",
          "kept/folder/file.md",
        ]);
        yield* fs.symlink(at("kept/file.md"), at("ai-docs/_tmp/file-link"));
        yield* fs.symlink(at("kept/folder"), at("ai-docs/_tmp/folder-link"));
        yield* fs.symlink(at("kept/folder"), at("ai-docs/_tmp/a/deep-link"));
        yield* fs.symlink(at("gone"), at("ai-docs/_tmp/broken-link"));
        const outcome = yield* clean(["--tmp", "--auto-confirm"]);
        expect(outcome.code).toBe(0);
        expect(outcome.stdout.split("\n")).toEqual([
          "[removed] ai-docs/_tmp/a/b.md",
          "[removed] ai-docs/_tmp/a/deep-link",
          "[removed] ai-docs/_tmp/broken-link",
          "[removed] ai-docs/_tmp/file-link",
          "[removed] ai-docs/_tmp/folder-link",
        ]);
        expect(yield* left("ai-docs")).toEqual(["_tmp"]);
        expect(yield* left("kept")).toEqual(["file.md", "folder", "folder/file.md"]);
      }),
    );

    it.effect("looks in no folder or area that is itself a symlink", () =>
      Effect.gen(function* () {
        const { at, clean, fs, left } = yield* repoInTempFolder([
          "ai-docs/+router.md",
          "work/+router.md",
          "kept/_tmp/file.md",
        ]);
        yield* fs.symlink(at("kept/_tmp"), at("ai-docs/_tmp"));
        yield* fs.symlink(at("kept"), at("work/area"));
        const outcome = yield* clean(["--all", "--auto-confirm"]);
        expect(outcome.code).toBe(0);
        expect(yield* left("kept")).toEqual(["_tmp", "_tmp/file.md"]);
        expect(yield* left("ai-docs")).toContain("_tmp");
      }),
    );
  });

  describe("ai-doc area add", () => {
    const PURPOSE = "invoices and tax. Open for anything about money.";
    const add = (name: string, purpose = PURPOSE) => [
      ...["ai-doc", "area", "add", name],
      ...["--purpose", purpose],
    ];
    const IGNORED = [
      "work/*/_inbox/*",
      "!work/*/_inbox/.gitkeep",
      "work/*/_outbox/*",
      "!work/*/_outbox/.gitkeep",
      "work/*/_tmp/*",
      "!work/*/_tmp/.gitkeep",
      "",
    ].join("\n");
    const AREA = [
      "_ai-docs",
      "_ai-docs/+router.md",
      "_ai-docs/GLOSSARY.md",
      "_inbox",
      "_inbox/.gitkeep",
      "_outbox",
      "_outbox/.gitkeep",
      "_tmp",
      "_tmp/.gitkeep",
    ];
    const ROUTER = [
      "# Work",
      "",
      "The work in this Repo that isn't code, by area: each area is a folder here, `work/<area>/`, with its own AI docs in `_ai-docs/`, and its own `_inbox/`, `_outbox/` and `_tmp/`, which the glossary describes. What every area shares is here: open an area's router before working in that area.",
      "",
      "## Description",
      "",
      "<!-- Say what work this Repo holds beyond its code, and what an agent should know before working in any area. -->",
      "",
      "## Router",
      "",
      "<!-- router -->",
      "- [GLOSSARY.md](./GLOSSARY.md): terms that mean the same thing in every area, the folders each area has among them. Read before an area's own glossary.",
      `- [finance/](./finance/_ai-docs/+router.md): ${PURPOSE}`,
    ].join("\n");
    /** `work/+router.md` with `entries` after finance's. */
    const routerWith = (...entries: ReadonlyArray<string>) =>
      `${[ROUTER, ...entries, "<!-- /router -->"].join("\n")}\n`;

    it.effect("work/'s new router lists what work/ already holds", () =>
      Effect.gen(function* () {
        const { read, run } = yield* repoOnRealDisk({
          "work/NOTES.md": "# Notes\n",
          "work/Getting started (v2).md": "# Getting started\n",
          "work/_adrs/0001-a.md": "# A\n",
          "work/tasks/+router.md": `# Tasks\n\n${block()}`,
        });
        expect((yield* run(add("finance"))).code).toBe(0);
        const listed =
          "rk listed this when it wrote this router: say what it holds and when to open it.";
        // rk's own entries first, then what it found there.
        expect(yield* read("work/+router.md")).toBe(
          routerWith(
            // By code point, as rk sorts: capitals before lowercase.
            `- [Getting started (v2).md](./Getting%20started%20%28v2%29.md): ${listed}`,
            `- [NOTES.md](./NOTES.md): ${listed}`,
            `- [_adrs/](./_adrs/): ${listed}`,
            `- [tasks/](./tasks/+router.md): ${listed}`,
          ),
        );
      }),
    );

    it.effect("the first area comes with work/ and what git ignores, and leaves the settings", () =>
      Effect.gen(function* () {
        const { left, read, run } = yield* repoOnRealDisk({});
        const settings = yield* read(".rk/settings.json");
        const outcome = yield* run(add("finance"));
        expect(outcome.code).toBe(0);
        expect(outcome.stdout).toBe("[created] area finance at work/finance");
        expect(outcome.stderr).toBe("");
        expect(yield* left("work")).toEqual(
          [
            "GLOSSARY.md",
            "+router.md",
            "finance",
            ...AREA.map((file) => `finance/${file}`),
          ].toSorted(),
        );
        expect(yield* read("work/+router.md")).toBe(routerWith());
        // What an area's folders are for, said once for every area.
        expect((yield* read("work/GLOSSARY.md")).split("\n")).toEqual([
          "# Work",
          "",
          "## Language",
          "",
          "**Inbox**:",
          "An area's `_inbox/`: files that come in to be worked on, such as a filled-in questionnaire. Git keeps none of them, and `rk ai-doc clean` empties it.",
          "_Avoid_: input, uploads",
          "",
          "**Outbox**:",
          "An area's `_outbox/`: finished files a person takes out of the work to act on, such as one to send or sign, and deletes once acted on. Git keeps none of them, and `rk ai-doc clean` empties it.",
          "_Avoid_: output, exports",
          "",
          "**Temp folder**:",
          "An area's `_tmp/`: throwaway files from agents' sessions, such as drafts and one-off scripts. Nothing in it is knowledge, git keeps none of it, and `rk ai-doc clean` empties it.",
          "_Avoid_: scratch, cache",
          "",
        ]);
        expect((yield* read("work/finance/_ai-docs/+router.md")).split("\n")).toEqual([
          "# Finance",
          "",
          "The AI docs of the finance area, `work/finance/`. It has its own `_inbox/`, `_outbox/` and `_tmp/` folders for work in this area.",
          "",
          "## Description",
          "",
          "invoices and tax. Open for anything about money.",
          "",
          "<!-- rk wrote this from the purpose the area was added with. Say more of what the finance area is for, who it serves, and what an agent should know before working in it. -->",
          "",
          "## Router",
          "",
          "<!-- router -->",
          "- [GLOSSARY.md](./GLOSSARY.md): terms specific to finance. Read before naming a concept here.",
          "<!-- /router -->",
          "",
        ]);
        expect(yield* read("work/finance/_ai-docs/GLOSSARY.md")).toBe("# Finance\n\n## Language\n");
        expect(yield* read("work/finance/_tmp/.gitkeep")).toBe("");
        expect(yield* read(".gitignore")).toBe(IGNORED);
        expect(yield* read(".rk/settings.json")).toBe(settings);
      }),
    );

    it.effect("a second area adds itself and its line, and changes nothing else", () =>
      Effect.gen(function* () {
        const { left, read, run } = yield* repoOnRealDisk({});
        yield* run(add("finance"));
        const shared = [".gitignore", ".rk/settings.json", "work/GLOSSARY.md"];
        const before = yield* Effect.forEach(shared, read);
        expect((yield* run(add("client-work", "briefs."))).code).toBe(0);
        expect(yield* left("work/client-work")).toEqual(AREA);
        expect(yield* read("work/client-work/_ai-docs/GLOSSARY.md")).toBe(
          "# Client work\n\n## Language\n",
        );
        expect(yield* read("work/+router.md")).toBe(
          routerWith("- [client-work/](./client-work/_ai-docs/+router.md): briefs."),
        );
        expect(yield* Effect.forEach(shared, read)).toEqual(before);
      }),
    );

    it.effect("--dry-run lists every file it would create or change, and writes nothing", () =>
      Effect.gen(function* () {
        const { fs, at, read, run } = yield* repoOnRealDisk({ ".gitignore": "dist\n" });
        const outcome = yield* run([...add("finance"), "--dry-run"]);
        expect(outcome.code).toBe(0);
        const changes = wouldDo(outcome.stdout);
        expect(changes.map((line) => line.trim().replace(/ +/, " ")).toSorted()).toEqual([
          "create work/+router.md",
          "create work/GLOSSARY.md",
          "create work/finance/_ai-docs/+router.md",
          "create work/finance/_ai-docs/GLOSSARY.md",
          "create work/finance/_inbox/.gitkeep",
          "create work/finance/_outbox/.gitkeep",
          "create work/finance/_tmp/.gitkeep",
          "update .gitignore",
        ]);
        expect(yield* fs.exists(at("work"))).toBe(false);
        expect(yield* read(".gitignore")).toBe("dist\n");
      }),
    );

    it.effect("--json gives the area and where it is", () =>
      Effect.gen(function* () {
        const { at, run } = yield* repoOnRealDisk({});
        const outcome = yield* run([...add(" finance "), "--json"]);
        expect(outcome.code).toBe(0);
        expect(JSON.parse(outcome.stdout)).toMatchObject({
          dryRun: false,
          runs: [],
          userRuns: [],
          areaName: "finance",
          areaPath: at("work/finance"),
        });
      }),
    );

    it.effect("a name already in work/ is refused before it asks for the purpose", () =>
      Effect.gen(function* () {
        const { left, run } = yield* repoOnRealDisk({ "work/finance/notes.md": "mine" });
        // Asking would meet an ended input and exit 130.
        const asking = { terminal: Effect.void };
        const outcome = yield* run(["ai-doc", "area", "add", "finance"], asking);
        expect(outcome.code).toBe(1);
        expect(outcome.stderr).toContain("work/finance already exists");
        expect(yield* left("work")).toEqual(["finance", "finance/notes.md"]);
      }),
    );

    it.effect.each(["Finance", "client work", "client_work", "-tax", "a/b", "..", ""])(
      "the malformed name %j is refused, and nothing is written",
      (name) =>
        Effect.gen(function* () {
          const { at, fs, run } = yield* repoOnRealDisk({});
          const outcome = yield* run(["ai-doc", "area", "add", "--purpose", PURPOSE, "--", name]);
          expect(outcome.code).toBe(1);
          expect(outcome.stderr).toContain("is not a valid area name");
          expect(yield* fs.exists(at("work"))).toBe(false);
        }),
    );

    it.effect.each(["  ", "one\ntwo"])(
      "the purpose %j, not one line of text, is refused",
      (purpose) =>
        Effect.gen(function* () {
          const { at, fs, run } = yield* repoOnRealDisk({});
          const outcome = yield* run(add("finance", purpose));
          expect(outcome.code).toBe(1);
          expect(outcome.stderr).toContain("The purpose must be one line");
          expect(yield* fs.exists(at("work"))).toBe(false);
        }),
    );

    it.effect("with nobody to ask, refuses naming both the name and the purpose", () =>
      Effect.gen(function* () {
        const { run } = yield* repoOnRealDisk({});
        const outcome = yield* run(["ai-doc", "area", "add"]);
        expect(outcome.code).toBe(1);
        expect(outcome.stderr).toContain("rk ai-doc area add <name> --purpose <purpose>");
      }),
    );

    it.effect("at a terminal, asks for the name and the purpose", () =>
      Effect.gen(function* () {
        const { read, run } = yield* repoOnRealDisk({});
        const keys = Effect.all([answer("finance"), answer(PURPOSE)]);
        expect((yield* run(["ai-doc", "area", "add"], { terminal: keys })).code).toBe(0);
        expect(yield* read("work/+router.md")).toBe(routerWith());
      }),
    );

    it.effect("ai-doc check and md check find nothing once an area is added", () =>
      Effect.gen(function* () {
        const { dir, run } = yield* repoOnRealDisk({});
        yield* gitInit(dir);
        yield* run(add("finance"));
        yield* run(add("client-work"));
        const outcome = yield* run(["ai-doc", "check", "--json"]);
        expect(outcome.code).toBe(0);
        expect(JSON.parse(outcome.stdout)).toEqual({ checked: 6 });
        expect((yield* run(["md", "check"])).stderr).toBe("");
      }),
    );

    /** finance's entry in `work/+router.md`. */
    const FINANCE = "- [finance/](./finance/_ai-docs/+router.md): money.";
    const A = "- [a/](./a/_ai-docs/+router.md): a.";

    it.effect.each([
      {
        name: "a section after its block",
        before: `# Ours\n\n${block(A)}\n## More\n\ntext\n`,
        after: `# Ours\n\n${block(A, FINANCE)}\n## More\n\ntext\n`,
      },
      {
        name: "an empty block",
        before: `# Ours\n\n${block()}\ntext\n`,
        after: `# Ours\n\n${block(FINANCE)}\ntext\n`,
      },
      {
        name: "entries in its block but none to a router",
        before: `# Ours\n\n${block("- [GLOSSARY.md](./GLOSSARY.md): terms.")}`,
        after: `# Ours\n\n${block("- [GLOSSARY.md](./GLOSSARY.md): terms.", FINANCE)}`,
      },
      {
        name: "an entry after its last one to a router",
        before: `# Ours\n\nSee [b/](./b/+router.md).\n\n${block(A, "- [_adrs/](./_adrs/): decisions.")}`,
        after: `# Ours\n\nSee [b/](./b/+router.md).\n\n${block(A, FINANCE, "- [_adrs/](./_adrs/): decisions.")}`,
      },
      {
        name: "a code fence showing the format before its block",
        before: `# Ours\n\n\`\`\`md\n${block("- [x](./x/): x.")}\`\`\`\n\n${block()}`,
        after: `# Ours\n\n\`\`\`md\n${block("- [x](./x/): x.")}\`\`\`\n\n${block(FINANCE)}`,
      },
    ])("a work/+router.md with $name only gains the area's entry", ({ before, after }) =>
      Effect.gen(function* () {
        const { at, fs, read, run } = yield* repoOnRealDisk({ "work/+router.md": before });
        expect((yield* run(add("finance", "money."))).code).toBe(0);
        expect(yield* read("work/+router.md")).toBe(after);
        expect(yield* fs.exists(at("work/GLOSSARY.md"))).toBe(false);
      }),
    );

    it.effect("refuses a work/+router.md with a block it can't read, and creates nothing", () =>
      Effect.gen(function* () {
        const { at, fs, run } = yield* repoOnRealDisk({
          "work/+router.md": "# Ours\n\n<!-- router -->\n",
        });
        const outcome = yield* run(add("finance", "money."));
        expect(outcome.code).toBe(1);
        expect(outcome.stderr).toContain("has a router block without both");
        expect(yield* fs.exists(at("work/finance"))).toBe(false);
      }),
    );

    it.effect("refuses a work/+router.md with no block, showing one, and creates nothing", () =>
      Effect.gen(function* () {
        const { at, fs, read, run } = yield* repoOnRealDisk({
          "work/+router.md": "# Ours\n\ntext\n",
        });
        const outcome = yield* run(add("finance", "money."));
        expect(outcome.code).toBe(1);
        expect(outcome.stderr).toContain(
          [
            "work/+router.md has no router block, and rk adds and removes entries only inside one: put its entries in a block, like this, then run this again",
            "",
            "<!-- router -->",
            "- [GLOSSARY.md](./GLOSSARY.md): terms used here. Read before naming a concept.",
            "- [guides/](./guides/+router.md): how to do each task. Open before starting one.",
            "<!-- /router -->",
          ].join("\n"),
        );
        expect(yield* read("work/+router.md")).toBe("# Ours\n\ntext\n");
        expect(yield* fs.exists(at("work/finance"))).toBe(false);
      }),
    );

    it.effect.each(["- [finance](finance/): old.", "- [finance/](./finance/_ai-docs/+router.md)"])(
      "the line %j an area deleted since left in work/+router.md's block is replaced",
      (left) =>
        Effect.gen(function* () {
          const { read, run } = yield* repoOnRealDisk({
            "work/+router.md": `# Work\n\n${block(left, A)}`,
          });
          expect((yield* run(add("finance", "money."))).code).toBe(0);
          expect(yield* read("work/+router.md")).toBe(`# Work\n\n${block(FINANCE, A)}`);
        }),
    );

    it.effect("what git ignores gains only what is missing", () =>
      Effect.gen(function* () {
        const kept = [
          ...["work/*/_inbox/*", "!work/*/_inbox/.gitkeep", "work/*/_outbox/*"],
          // Before the line it makes an exception to, it would have no effect.
          "!work/*/_tmp/.gitkeep",
        ].join("\n");
        const { read, run } = yield* repoOnRealDisk({ ".gitignore": kept });
        expect((yield* run(add("finance"))).code).toBe(0);
        expect(yield* read(".gitignore")).toBe(
          `${kept}\n\n!work/*/_outbox/.gitkeep\nwork/*/_tmp/*\n!work/*/_tmp/.gitkeep\n`,
        );
      }),
    );
  });

  describe("ai-doc area rm", () => {
    const CLIENT_WORK = "- [client-work/](./client-work/_ai-docs/+router.md): briefs.";
    const ROUTER = `# Work\n\n${block("- [finance/](./finance/_ai-docs/+router.md): money.", CLIENT_WORK)}`;
    const FILES = {
      "work/+router.md": ROUTER,
      "work/finance/_ai-docs/+router.md": "# Finance\n",
      "work/finance/_tmp/draft.md": "text",
      "work/client-work/_ai-docs/+router.md": "# Client work\n",
      "work/_adrs/0001-one.md": "# One\n",
    };
    const rm = (...args: ReadonlyArray<string>) => ["ai-doc", "area", "rm", ...args];

    it.effect("takes no file in work/ for an area, and deletes nothing", () =>
      Effect.gen(function* () {
        const { at, fs, run } = yield* repoOnRealDisk({ ...FILES, "work/makefile": "all:\n" });
        const outcome = yield* run(rm("makefile", "--auto-confirm"));
        expect(outcome.code).toBe(1);
        expect(outcome.stderr).toMatch(/named makefile.*client-work, finance$/m);
        expect(yield* fs.exists(at("work/makefile"))).toBe(true);
      }),
    );

    it.effect("refuses a work/+router.md with no block, and deletes nothing", () =>
      Effect.gen(function* () {
        const { at, fs, run } = yield* repoOnRealDisk({
          ...FILES,
          "work/+router.md": "# Work\n\n- [finance/](./finance/_ai-docs/+router.md): money.\n",
        });
        const outcome = yield* run(rm("finance", "--auto-confirm"));
        expect(outcome.code).toBe(1);
        expect(outcome.stderr).toContain("work/+router.md has no router block");
        expect(yield* fs.exists(at("work/finance/_tmp/draft.md"))).toBe(true);
      }),
    );

    it.effect(
      "removes the area's entries in the block however they link, and leaves the router's other lines",
      () =>
        Effect.gen(function* () {
          const { read, run } = yield* repoOnRealDisk({
            ...FILES,
            // The link outside the block is prose, and stays.
            "work/+router.md": `# Work\n\n- See [finance/](./finance/).\n\n${block(
              "- [finance](finance/): money.",
              "- [money](<./finance/_ai-docs/+router.md#top>): again.",
              CLIENT_WORK,
            )}`,
          });
          expect((yield* run(rm("finance", "--auto-confirm"))).code).toBe(0);
          expect(yield* read("work/+router.md")).toBe(
            `# Work\n\n- See [finance/](./finance/).\n\n${block(CLIENT_WORK)}`,
          );
        }),
    );

    it.effect(
      "--auto-confirm deletes the area and its line in work/+router.md, and nothing else",
      () =>
        Effect.gen(function* () {
          const { left, read, run } = yield* repoOnRealDisk(FILES);
          const settings = yield* read(".rk/settings.json");
          const outcome = yield* run(rm("finance", "--auto-confirm"));
          expect(outcome.code).toBe(0);
          expect(outcome.stdout).toBe("[removed] area finance at work/finance");
          expect(yield* left("work")).toEqual([
            "+router.md",
            "_adrs",
            "_adrs/0001-one.md",
            "client-work",
            "client-work/_ai-docs",
            "client-work/_ai-docs/+router.md",
          ]);
          expect(yield* read("work/+router.md")).toBe(`# Work\n\n${block(CLIENT_WORK)}`);
          expect(yield* read(".rk/settings.json")).toBe(settings);
        }),
    );

    it.effect("--dry-run lists what it would remove and change, and deletes nothing", () =>
      Effect.gen(function* () {
        const { at, fs, read, run } = yield* repoOnRealDisk(FILES);
        const outcome = yield* run(rm("finance", "--dry-run"));
        expect(outcome.code).toBe(0);
        expect(wouldDo(outcome.stdout).map((line) => line.trim().replace(/ +/, " "))).toEqual([
          "remove work/finance",
          "update work/+router.md",
        ]);
        expect(yield* fs.exists(at("work/finance/_tmp/draft.md"))).toBe(true);
        expect(yield* read("work/+router.md")).toBe(ROUTER);
      }),
    );

    it.effect("at a terminal, answered no, deletes nothing and says so", () =>
      Effect.gen(function* () {
        const { at, fs, run } = yield* repoOnRealDisk(FILES);
        const outcome = yield* run(rm("finance"), { terminal: answer("no") });
        expect(outcome.code).toBe(0);
        expect(outcome.stdout).toContain("[aborted]");
        expect(yield* fs.exists(at("work/finance"))).toBe(true);
      }),
    );

    it.effect("at a terminal, deletes the area once yes is typed", () =>
      Effect.gen(function* () {
        const { at, fs, run } = yield* repoOnRealDisk(FILES);
        expect((yield* run(rm("finance"), { terminal: answer("yes") })).code).toBe(0);
        expect(yield* fs.exists(at("work/finance"))).toBe(false);
      }),
    );

    it.effect("at a terminal with no name, offers the areas to pick from", () =>
      Effect.gen(function* () {
        const { at, fs, run } = yield* repoOnRealDisk(FILES);
        expect((yield* run(rm("--auto-confirm"), { terminal: ENTER })).code).toBe(0);
        expect(yield* fs.exists(at("work/client-work"))).toBe(false);
        expect(yield* fs.exists(at("work/finance"))).toBe(true);
      }),
    );

    it.effect("with nobody to ask, refuses listing the areas there are", () =>
      Effect.gen(function* () {
        const { run } = yield* repoOnRealDisk(FILES);
        const outcome = yield* run(rm());
        expect(outcome.code).toBe(1);
        expect(outcome.stderr).toContain("Available: client-work, finance");
        expect(outcome.stderr).toContain("rk ai-doc area rm <name>");
      }),
    );

    it.effect(
      "without --auto-confirm and nobody to ask, refuses naming it, and deletes nothing",
      () =>
        Effect.gen(function* () {
          const { at, fs, run } = yield* repoOnRealDisk(FILES);
          const outcome = yield* run(rm("finance"));
          expect(outcome.code).toBe(1);
          expect(outcome.stderr).toContain("rk ai-doc area rm finance --auto-confirm");
          expect(yield* fs.exists(at("work/finance"))).toBe(true);
        }),
    );

    it.effect.each(["accounts", "_adrs", "+router.md"])(
      "%s, not an area, is refused listing those there are",
      (name) =>
        Effect.gen(function* () {
          const { left, run } = yield* repoOnRealDisk(FILES);
          const before = yield* left("work");
          const outcome = yield* run(rm(name, "--auto-confirm"));
          expect(outcome.code).toBe(1);
          expect(outcome.stderr).toContain(
            `no area in work/ is named ${name}. Available: client-work, finance`,
          );
          expect(yield* left("work")).toEqual(before);
        }),
    );

    it.effect("ai-doc check and md check find nothing once an area added is removed", () =>
      Effect.gen(function* () {
        const { dir, run } = yield* repoOnRealDisk({});
        yield* gitInit(dir);
        yield* run(["ai-doc", "area", "add", "finance", "--purpose", "money."]);
        yield* run(["ai-doc", "area", "add", "client-work", "--purpose", "briefs."]);
        expect((yield* run(rm("finance", "--auto-confirm"))).code).toBe(0);
        const outcome = yield* run(["ai-doc", "check", "--json"]);
        expect(outcome.code).toBe(0);
        expect(JSON.parse(outcome.stdout)).toEqual({ checked: 4 });
        expect((yield* run(["md", "check"])).stderr).toBe("");
      }),
    );
  });

  describe("doctor", () => {
    /** With one Finding of each kind: one `--fix` fixes and one to decide, in `@repo/foo`, and an error in an example. */
    const oneOfEach = {
      ...TestRepo.EMPTY,
      ...TestRepo.privatePackage("a"),
      ...examplesIn("a", WRONG_EXAMPLE),
      ...PARTLY_FIXABLE,
    };

    it.effect("finding nothing exits 0 and says what each check covered, by check", () =>
      Effect.gen(function* () {
        const { repo } = yield* compiled(BUILT);
        const outcome = yield* run(repo, ["doctor"]);
        expect(outcome.code).toBe(0);
        expect(outcome.stdout.split("\n")).toEqual([
          "(pkg)    [pass] All 2 packages are set up correctly in package.json and tsconfig.build.json",
          "(dts)    [pass] All 2 declaration files in @acme/a typecheck",
          "(dts)    [pass] 1 declaration file in @acme/b typechecks",
          "(jsdoc)  [pass] All 3 examples in @acme/a typecheck",
          "(jsdoc)  [pass] 1 example in @acme/b typechecks",
          "(ai-doc) [pass] No AI docs to check",
          "(md)     [pass] No Markdown files to check",
          "(lint)   [pass] All 2 source files name each lint rule they turn off",
        ]);
        expect(outcome.stderr).toBe("");
      }),
    );

    it.effect("--json gives one Result covering every check", () =>
      Effect.gen(function* () {
        const { repo } = yield* compiled({ ...BUILT, ...FIXABLE });
        const outcome = yield* run(repo, ["doctor", "--fix", "--json"]);
        expect(outcome.code).toBe(0);
        expect(JSON.parse(outcome.stdout)).toEqual({
          dryRun: false,
          changes: [{ _tag: "Update", path: FOO_MANIFEST }],
          runs: ["vp fmt"],
          userRuns: [],
          examples: {
            checked: 4,
            packages: [
              { packageName: "@acme/a", packagePath: "/repo/packages/a", examples: 3 },
              { packageName: "@acme/b", packagePath: "/repo/packages/b", examples: 1 },
            ],
          },
          declarations: {
            checked: 3,
            packages: [
              { packageName: "@acme/a", packagePath: "/repo/packages/a", declarations: 2 },
              { packageName: "@acme/b", packagePath: "/repo/packages/b", declarations: 1 },
            ],
          },
          aiDocs: { checked: 0 },
          markdown: { checked: 0 },
          sources: { checked: 2 },
        });
      }),
    );

    it.effect("fails once, listing every check's Findings by check, and writes nothing", () =>
      Effect.gen(function* () {
        const { repo } = yield* compiled(oneOfEach);
        const outcome = yield* run(repo, ["doctor"]);
        expect(outcome.code).toBe(1);
        expect(outcome.stdout).toBe("");
        const [, error = ""] = outcome.stderr.split("ERROR\n");
        expect(error.trimEnd().split("\n")).toEqual([
          expect.stringMatching(/^ {2}\(pkg\) {3}\[packages\/foo\/package\.json\]: .*#src/),
          expect.stringMatching(/^ {4}imports /),
          expect.stringMatching(
            /^ {2}\(pkg\) {3}\[packages\/foo\/package\.json\]: .*publishConfig/,
          ),
          expect.stringMatching(/^ {4}\S/),
          "  (jsdoc) [packages/a/src/index.ts:3:10]: TS2322 Type 'number' is not assignable to type 'string'.",
          "  rk doctor: 3 problems found, 1 fixable with rk doctor --fix",
        ]);
        expect(yield* repo.draft.readFileString(FOO_MANIFEST)).toBe(oneOfEach[FOO_MANIFEST]);
      }),
    );

    it.effect("with the compiler missing, reports it as a Finding and runs every other check", () =>
      Effect.gen(function* () {
        const files = Object.fromEntries(
          Object.entries(TestRepo.PACKAGES).filter(
            ([file]) => file !== `${root}/node_modules/.bin/tsrs`,
          ),
        );
        const { repo } = yield* inMemory({
          files: { ...files, ...FIXABLE, "/repo/ai-docs/+router.md": "[b](./B.md)\n" },
        });
        const outcome = yield* run(repo, ["doctor"]);
        expect(outcome.code).toBe(1);
        expect(outcome.stderr).toContain("(pkg)    [packages/foo/package.json]");
        expect(outcome.stderr).toContain("(dts)    [.rk/settings.json]");
        expect(outcome.stderr).toContain("(jsdoc)  [.rk/settings.json]");
        expect(outcome.stderr).toContain("(ai-doc) [ai-docs/+router.md]");
        expect(outcome.stderr).toContain("(md)     [ai-docs/+router.md]");
      }),
    );

    it.effect("runs ai-doc check, md check and lint check, and names each in its Findings", () =>
      Effect.gen(function* () {
        const { repo } = yield* inMemory({
          files: {
            ...TestRepo.EMPTY,
            "/repo/ai-docs/+router.md": "[b](./B.md)\n",
            "/repo/a.ts": "/* oxlint-disable */\n",
          },
        });
        const outcome = yield* run(repo, ["doctor"]);
        expect(outcome.code).toBe(1);
        // Where each Finding is, and whose: their words are checked in the tests about them.
        expect(problemsIn(outcome.stderr).map((line) => line.replace(/\]: .*$/, "]"))).toEqual([
          "  (ai-doc) [ai-docs/+router.md]",
          "  (md)     [ai-docs/+router.md]",
          "  (lint)   [a.ts:1:1]",
        ]);
      }),
    );

    it.effect("--fix fixes what it can, then fails on what needs a decision", () =>
      Effect.gen(function* () {
        const { manifest, repo } = yield* compiled(oneOfEach);
        const outcome = yield* run(repo, ["doctor", "--fix"]);
        expect(outcome.code).toBe(1);
        const [wrote = "", left = ""] = outcome.stderr.split("ERROR");
        expect(wrote).toContain("(pkg) [updated] packages/foo/package.json");
        expect(problemsIn(left).map((line) => line.replace(/: .*/, ""))).toEqual([
          "  (pkg)   [packages/foo/package.json]",
          "  (jsdoc) [packages/a/src/index.ts:3:10]",
        ]);
        expect(yield* manifest("packages/foo")).toMatchObject(FIXED);
      }),
    );

    it.effect("--fix with nothing left to decide lists what it wrote, then what it checked", () =>
      Effect.gen(function* () {
        const { repo } = yield* compiled({ ...BUILT, ...FIXABLE });
        const outcome = yield* run(repo, ["doctor", "--fix"]);
        expect(outcome.code).toBe(0);
        const [wrote, ...checked] = outcome.stdout.split("\n");
        expect(wrote).toBe("(pkg)    [updated] packages/foo/package.json");
        // Each line is a check that passed, under its name.
        expect(checked.map((line) => line.replace(/ +\[pass\] .*/, ""))).toEqual([
          "(pkg)",
          "(dts)",
          "(dts)",
          "(jsdoc)",
          "(jsdoc)",
          "(ai-doc)",
          "(md)",
          "(lint)",
        ]);
      }),
    );

    describe("a cycle of Repo dependencies", () => {
      /** The private package `folder`, which lists `field`'s `on` from the Repo. */
      const depending = (folder: string, field: string, ...on: ReadonlyArray<string>) =>
        TestRepo.privatePackage(folder, {
          [field]: Object.fromEntries(on.map((name) => [name, "workspace:*"])),
        });

      it.effect("is reported once each, for a person to settle, so --fix leaves it", () =>
        Effect.gen(function* () {
          const { commits, repo } = yield* inMemory({
            files: {
              ...TestRepo.EMPTY,
              ...depending("a", "dependencies", "@repo/a", "@repo/b"),
              ...depending("b", "devDependencies", "@repo/c", "@repo/d"),
              ...depending("c", "peerDependencies", "@repo/a"),
              ...depending("d", "devDependencies", "@repo/e"),
              ...depending("e", "devDependencies", "@repo/d"),
            },
          });
          for (const flags of [[], ["--fix"]]) {
            const outcome = yield* run(repo, ["doctor", ...flags]);
            expect(outcome.code).toBe(1);
            expect(problemsIn(outcome.stderr)).toEqual([
              "  (pkg) [packages/a/package.json]: @repo/a -> @repo/b -> @repo/c -> @repo/a is a cycle, which stops vp run -r build once one of them has a build script",
              "  (pkg) [packages/d/package.json]: @repo/d -> @repo/e -> @repo/d is a cycle, which stops vp run -r build once one of them has a build script",
            ]);
            expect(outcome.stderr).toContain(
              "    drop one of these dependencies, or move what they share into a package both depend on",
            );
          }
          expect(yield* commits).toEqual([]);
        }),
      );

      it.effect("is none through optionalDependencies, npm, or a package's own name", () =>
        Effect.gen(function* () {
          const { repo } = yield* inMemory({
            files: {
              ...TestRepo.EMPTY,
              ...depending("a", "devDependencies", "@repo/a", "@repo/b", "@repo/c"),
              ...depending("b", "optionalDependencies", "@repo/a"),
              ...TestRepo.privatePackage("c", { devDependencies: { "@repo/a": "^1.0.0" } }),
            },
          });
          expect((yield* run(repo, ["doctor"])).code).toBe(0);
        }),
      );

      it.effect("through an app is reported as the dependency on the app alone", () =>
        Effect.gen(function* () {
          const { repo } = yield* inMemory({
            files: {
              ...TestRepo.EMPTY,
              ...depending("a", "devDependencies", "@repo/web"),
              ...manifestIn("apps/web", {
                name: "@repo/web",
                private: true,
                dependencies: { "@repo/a": "workspace:*" },
              }),
            },
          });
          const { stderr } = yield* run(repo, ["doctor"]);
          expect(problemsIn(stderr)).toEqual([expect.stringContaining("an app")]);
        }),
      );
    });

    it.effect("a check that can't run fails with its error alone, and --fix writes nothing", () =>
      Effect.gen(function* () {
        const { commits, repo } = yield* inMemory({
          files: oneOfEach,
          exec: () => Effect.succeed({ output: "", exitCode: 254 }),
        });
        const outcome = yield* run(repo, ["doctor", "--fix"]);
        expect(outcome.code).toBe(1);
        expect(outcome.stderr).toContain("effect-tsgo tsrs exited 254");
        expect(problemsIn(outcome.stderr)).toEqual([]);
        expect(yield* commits).toEqual([]);
      }),
    );
  });

  describe("a group with no command", () => {
    it.effect.each([
      { args: ["pkg"], lists: "make-public" },
      { args: [], lists: "pkg" },
    ])("$args shows its help on stdout and exits 0", ({ args, lists }) =>
      Effect.gen(function* () {
        const { repo } = yield* inMemory();
        const outcome = yield* run(repo, args);
        expect(outcome.code).toBe(0);
        expect(outcome.stdout).toContain(lists);
      }),
    );
  });

  describe("finding the Repo", () => {
    const scopes = ["--private-scope", "@repo", "--public-scope", "@acme"];
    const PNPM = { "pnpm-workspace.yaml": "packages:\n  - packages/*\n" };
    const ROOT_MANIFEST = { "package.json": '{ "devDependencies": { "tsrs": "1.0.0" } }' };

    /** A real folder holding `files`, and `rk` run in one of its folders as the executable runs it. */
    const folderWith = Effect.fnUntraced(function* (files: Readonly<Record<string, string>>) {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      // Resolved, as the Repo's root is: on macOS the temp folder is behind a symlink.
      const dir = yield* fs.realPath(yield* fs.makeTempDirectoryScoped({ prefix: "rk-root-" }));
      const at = (file: string) => path.join(dir, file);
      for (const [file, text] of Object.entries(files)) {
        yield* fs.makeDirectory(path.dirname(at(file)), { recursive: true });
        yield* fs.writeFileString(at(file), text);
      }
      const draft = yield* draftOnDisk;
      const layer = Services.layer({ templatesDir: TEMPLATES_DIR }).pipe(
        Layer.provide(realProcesses),
      );
      return {
        dir,
        exists: (file: string) => fs.exists(at(file)),
        read: (file: string) => fs.readFileString(at(file)),
        run: (args: ReadonlyArray<string>, from = ".") =>
          runIn({ layer, draft }, args, { cwd: at(from) }),
      };
    });

    /** stderr on one line, however the terminal's width wrapped it. */
    const said = ({ stderr }: { readonly stderr: string }) => stderr.replaceAll(/\s+/g, " ");

    it.effect("from a folder inside it, uses the nearest one holding .rk/settings.json", () =>
      Effect.gen(function* () {
        const { run, read } = yield* folderWith({
          ...PNPM,
          ...ROOT_MANIFEST,
          ".rk/settings.json": SET_UP[SETTINGS_FILE],
          // Neither marks a root: a pnpm workspace of its own, and a stray `.rk`.
          "packages/foo/pnpm-workspace.yaml": "packages: []\n",
          "packages/foo/src/.rk/notes.md": "",
        });
        expect((yield* run(["config", "--public-scope", "@other"], "packages/foo/src")).code).toBe(
          0,
        );
        expect(yield* read(".rk/settings.json")).toContain('"publicScope": "@other"');
      }),
    );

    it.effect.each([
      { args: [] },
      { args: ["pkg"] },
      { args: ["pkg", "check"] },
      { args: ["doctor"] },
      { args: ["config", "--public-scope", "@acme"] },
    ])("with none set up, `$args` fails naming the folder it ran in and rk init", ({ args }) =>
      Effect.gen(function* () {
        for (const files of [{}, { ...PNPM, ...ROOT_MANIFEST }]) {
          const { dir, run } = yield* folderWith({ ...files, "some/folder/file.md": "" });
          const outcome = yield* run(args, "some/folder");
          expect(outcome.code).toBe(1);
          expect(said(outcome)).toContain(
            `Could not find .rk/settings.json in ${dir}/some/folder or any parent directory. Run rk init in the repo's root to set it up`,
          );
          expect(outcome.stdout).toBe("");
        }
      }),
    );

    it.effect.each([{ args: [] }, { args: ["pkg"] }, { args: ["init"] }])(
      "with none set up, `$args --help` still shows its help",
      ({ args }) =>
        Effect.gen(function* () {
          const { run } = yield* folderWith({});
          const outcome = yield* run([...args, "--help"]);
          expect(outcome.code).toBe(0);
          expect(outcome.stdout).toContain("USAGE");
        }),
    );

    it.effect("init sets up the folder it is run in", () =>
      Effect.gen(function* () {
        const { run, read } = yield* folderWith({ ...PNPM, ...ROOT_MANIFEST });
        expect((yield* run(["init", ...scopes])).code).toBe(0);
        expect(yield* read(".rk/settings.json")).toContain('"publicScope": "@acme"');
      }),
    );

    /** What links the Package skills of the Repo's dependencies into it. */
    const SYNC_SKILLS = "vpx skills sync -y -r";

    it.effect.each([{ flags: [] }, { flags: ["--dry-run"] }])(
      "init $flags suggests syncing skills when camocado-repokit isn't in the Repo",
      ({ flags }) =>
        Effect.gen(function* () {
          const { run } = yield* folderWith({ ...PNPM, ...ROOT_MANIFEST });
          expect((yield* run(["init", ...scopes, ...flags])).stderr).toContain(SYNC_SKILLS);
        }),
    );

    it.effect("init suggests syncing skills on a Repo already set up too", () =>
      Effect.gen(function* () {
        const { run } = yield* folderWith({
          ...PNPM,
          ...ROOT_MANIFEST,
          ".rk/settings.json": SET_UP[SETTINGS_FILE],
        });
        const outcome = yield* run(["init", "--public-scope", "@other"]);
        expect(outcome.code).toBe(0);
        expect(outcome.stderr).toContain(SYNC_SKILLS);
      }),
    );

    it.effect.each([{ folder: ".agents/skills" }, { folder: ".claude/skills" }])(
      "init says nothing of skills when camocado-repokit is in $folder",
      ({ folder }) =>
        Effect.gen(function* () {
          const { run } = yield* folderWith({
            ...PNPM,
            ...ROOT_MANIFEST,
            [`${folder}/camocado-repokit/SKILL.md`]: "---\nname: camocado-repokit\n---\n",
          });
          const outcome = yield* run(["init", ...scopes]);
          expect({ code: outcome.code, stderr: outcome.stderr }).toEqual({ code: 0, stderr: "" });
        }),
    );

    it.effect("init writes no skill, link or instructions for agents", () =>
      Effect.gen(function* () {
        const { run, exists } = yield* folderWith({ ...PNPM, ...ROOT_MANIFEST });
        expect((yield* run(["init", ...scopes])).code).toBe(0);
        const files = [".agents", ".claude", "CLAUDE.md", "AGENTS.md"];
        expect(yield* Effect.filter(files, exists)).toEqual([]);
      }),
    );

    it.effect(
      "init again at the root of a Repo set up, changes its settings rather than refusing",
      () =>
        Effect.gen(function* () {
          const { run, read } = yield* folderWith({
            ...PNPM,
            ...ROOT_MANIFEST,
            ".rk/settings.json": SET_UP[SETTINGS_FILE],
          });
          expect((yield* run(["init", "--public-scope", "@other"])).code).toBe(0);
          expect(yield* read(".rk/settings.json")).toContain('"publicScope": "@other"');
        }),
    );

    it.effect("init sets up no folder above the one it is run in", () =>
      Effect.gen(function* () {
        const { dir, run, exists } = yield* folderWith({
          ...PNPM,
          ...ROOT_MANIFEST,
          "packages/a.md": "",
        });
        const outcome = yield* run(["init", ...scopes], "packages");
        expect(outcome.code).toBe(1);
        expect(said(outcome)).toContain(
          `Could not tell which package manager ${dir}/packages uses`,
        );
        expect(yield* exists(".rk")).toBe(false);
        expect(yield* exists("packages/.rk")).toBe(false);
      }),
    );

    it.effect("init inside a Repo already set up refuses, naming its root", () =>
      Effect.gen(function* () {
        const { dir, run, read, exists } = yield* folderWith({
          ...PNPM,
          ...ROOT_MANIFEST,
          ".rk/settings.json": SET_UP[SETTINGS_FILE],
          // Enough for init to set it up, were it not inside one.
          "packages/foo/pnpm-workspace.yaml": "packages:\n  - packages/*\n",
          "packages/foo/package.json": ROOT_MANIFEST["package.json"],
          // Looking for `.rk/settings.json` in this folder fails, as it can't hold one.
          "packages/.rk": "",
        });
        const outcome = yield* run(["init", ...scopes], "packages/foo");
        expect(outcome.code).toBe(1);
        expect(said(outcome)).toContain(
          `packages/foo is inside the repo at ${dir}, which is already set up. Run rk init there to change its settings`,
        );
        expect(yield* read(".rk/settings.json")).toBe(SET_UP[SETTINGS_FILE]);
        expect(yield* exists("packages/foo/.rk")).toBe(false);
      }),
    );

    it.effect("init inside a Repo whose tools rk doesn't support refuses the same way", () =>
      Effect.gen(function* () {
        const { run } = yield* folderWith({
          "bun.lock": "",
          ".rk/settings.json": SET_UP[SETTINGS_FILE],
          "packages/foo/package.json": "{}",
        });
        const outcome = yield* run(["init", ...scopes], "packages/foo");
        expect(outcome.code).toBe(1);
        expect(said(outcome)).toContain("packages/foo is inside the repo at");
      }),
    );

    it.effect.each([
      { holding: "only a lockfile", files: { "pnpm-lock.yaml": "" } },
      { holding: "a workspace file listing no packages", files: { "pnpm-workspace.yaml": "" } },
    ])("init refuses a folder with $holding, since it is no monorepo", ({ files }) =>
      Effect.gen(function* () {
        const { run, exists } = yield* folderWith({ ...ROOT_MANIFEST, ...files });
        const outcome = yield* run(["init", ...scopes]);
        expect(outcome.code).toBe(1);
        expect(said(outcome)).toMatch(/lists no workspace patterns.*and run rk init again/);
        expect(yield* exists(".rk")).toBe(false);
      }),
    );
  });

  describe("on the real toolchain", () => {
    /**
     * A Repo on the real disk holding `files`, run on pnpm and vp from the root
     * `.rk/settings.json` marks, as `bin.ts` runs rk.
     */
    const onRealToolchain = Effect.fnUntraced(function* (files: Readonly<Record<string, string>>) {
      const path = yield* Path.Path;
      // This Repo's pnpm, so a fixture never downloads another.
      const devEngines = yield* TestPnpm.devEngines(path.resolve(import.meta.dirname, "../../.."));
      const rootManifest = JSON.stringify({ name: "monorepo", private: true, devEngines });
      const { runOn, ...disk } = yield* writtenToDisk({ "package.json": rootManifest, ...files });
      const repoLayer = Services.layer({ templatesDir: TEMPLATES_DIR }).pipe(
        Layer.provide(realProcesses),
      );
      return { ...disk, run: runOn(repoLayer) };
    });

    describe("pkg check --fix", () => {
      const files = {
        "packages/foo/package.json": JSON.stringify({
          name: "@acme/foo",
          exports: { ".": "./src/index.ts" },
        }),
      };

      it.effect("run through a symlink to the Repo, writes under the Repo's real path", () =>
        Effect.gen(function* () {
          const { dir, fs, run } = yield* onRealToolchain(files);
          const link = `${dir}-link`;
          yield* fs.symlink(dir, link);
          yield* Effect.addFinalizer(() => fs.remove(link).pipe(Effect.ignore));
          const outcome = yield* run(["pkg", "check", "--fix", "--json"], { cwd: link });
          expect(outcome.code).toBe(0);
          expect(JSON.parse(outcome.stdout)).toMatchObject({
            changes: [
              { _tag: "Update", path: `${dir}/packages/foo/package.json` },
              { _tag: "Create", path: `${dir}/packages/foo/tsconfig.build.json` },
            ],
            runs: ["vp fmt"],
          });
        }),
      );

      it.effect("leaves what it wrote, once vp fmt formats it, as pkg check wants it", () =>
        Effect.gen(function* () {
          const { run } = yield* onRealToolchain(files);
          expect((yield* run(["pkg", "check", "--fix"])).code).toBe(0);
          expect((yield* run(["pkg", "check"])).code).toBe(0);
        }),
      );
    });

    describe("jsdoc check", () => {
      const greeter = [
        "/**",
        " * Greets.",
        " *",
        " * ```ts",
        ' * import { greet } from "@acme/a/Greeter"',
        " *",
        ' * const unused = greet("a")',
        " * ```",
        " *",
        " * ```ts",
        ' * import { hello } from "@acme/a/Greeter"',
        " * ```",
        " *",
        " * ```ts skip-check",
        " * notChecked(",
        " * ```",
        " */",
        "export const greet = (name: string): string => name;",
        "",
      ].join("\n");
      const util = [
        "/**",
        " * ```ts",
        ' * const n: number = "one"',
        " * ```",
        " */",
        "export const util = 1;",
        "",
      ].join("\n");
      const greeting = {
        "packages/a/package.json": JSON.stringify({
          name: "@acme/a",
          type: "module",
          exports: { "./*": "./src/*.ts" },
        }),
        "packages/a/tsconfig.json": JSON.stringify({
          compilerOptions: {
            strict: true,
            noEmit: true,
            module: "nodenext",
            moduleResolution: "nodenext",
            allowImportingTsExtensions: true,
            noUnusedLocals: true,
            types: [],
          },
          include: ["src/**/*.ts"],
        }),
        "packages/a/src/Greeter.ts": greeter,
        "packages/a/src/deep/internal/Util.ts": util,
        "packages/a/.rk-docs-old/example-1.ts": "left by a killed run",
      };
      /** A Repo of `files` with this Repo's effect-tsgo linked in, as an install would link it. */
      const withExamples = Effect.fnUntraced(function* (
        files: Readonly<Record<string, string>> = greeting,
      ) {
        const repo = yield* onRealToolchain(files);
        const path = yield* Path.Path;
        const bin = repo.at("node_modules/.bin/effect-tsgo");
        yield* repo.fs.makeDirectory(path.dirname(bin), { recursive: true });
        yield* repo.fs.symlink(
          path.resolve(import.meta.dirname, "../../../node_modules/.bin/effect-tsgo"),
          bin,
        );
        return repo;
      });
      /** Where each error is and its code, from the lines that list them. */
      const errorsIn = (stderr: string) =>
        problemsIn(stderr).map((line) =>
          line.replace(/^ {2}\[(\S+):(\d+):\d+\]: (TS\d+) .*$/, "$1:$2 $3"),
        );

      it.effect("fails listing each error in an example at its line in the source", () =>
        Effect.gen(function* () {
          const { run } = yield* withExamples();
          const outcome = yield* run(["jsdoc", "check", "--", "effect-tsgo", "tsrs"]);
          expect(outcome.code).toBe(1);
          expect(errorsIn(outcome.stderr)).toEqual([
            "packages/a/src/Greeter.ts:11 TS2305",
            "packages/a/src/deep/internal/Util.ts:3 TS2322",
          ]);
        }),
      );

      it.effect("prints of a number given to a string what the tests' fake compiler does", () =>
        Effect.gen(function* () {
          const files = {
            ...TestRepo.privatePackage("a"),
            ...examplesIn("a", "1;", `const fine = 2\n${WRONG_EXAMPLE}`),
          };
          const onDisk = yield* withExamples(
            Object.fromEntries(
              Object.entries(files).map(([file, text]) => [file.slice(`${root}/`.length), text]),
            ),
          );
          const { repo } = yield* compiled({ ...TestRepo.EMPTY, ...files });
          const args = ["jsdoc", "check", "--", "effect-tsgo", "tsrs"];
          const real = yield* onDisk.run(args);
          expect(problemsIn(real.stderr)).toHaveLength(1);
          expect((yield* run(repo, args)).stderr).toBe(real.stderr);
        }),
      );

      it.effect("leaves nothing in a package whose own config emits, and lets it", () =>
        Effect.gen(function* () {
          const example = " * ```ts\n * const name = 1\n * ```";
          const { at, fs, run } = yield* withExamples({
            "packages/a/package.json": greeting["packages/a/package.json"],
            "packages/a/tsconfig.json": JSON.stringify({
              compilerOptions: {
                strict: true,
                composite: true,
                declarationMap: true,
                rootDir: "src",
                outDir: "dist",
                // Under these, a file with no import or export is a script, whose names are global.
                module: "esnext",
                moduleResolution: "bundler",
                types: [],
              },
              include: ["src"],
            }),
            "packages/a/src/A.ts": `/**\n${example}\n *\n${example}\n */\nexport const a = 1;\n`,
          });
          const outcome = yield* run(["jsdoc", "check", "--", "effect-tsgo", "tsrs"]);
          expect(outcome.stderr).toBe("");
          expect(outcome.code).toBe(0);
          expect((yield* fs.readDirectory(at("packages/a"))).toSorted()).toEqual([
            "package.json",
            "src",
            "tsconfig.json",
          ]);
        }),
      );

      it.effect("lists a warning effect-tsgo fails on, as it does an error", () =>
        Effect.gen(function* () {
          const path = yield* Path.Path;
          const code = [
            "/**",
            " * ```ts",
            ' * import * as Effect from "effect/Effect"',
            ' * const failing = Effect.fail(new Error("x"))',
            " * ```",
            " */",
            "export const a = 1;",
            "",
          ].join("\n");
          const { at, fs, run } = yield* withExamples({
            ...greeting,
            "packages/a/tsconfig.json": greeting["packages/a/tsconfig.json"].replace(
              '"strict"',
              '"plugins":[{"name":"@effect/language-service"}],"strict"',
            ),
            "packages/a/src/Greeter.ts": code,
            "packages/a/src/deep/internal/Util.ts": "",
          });
          yield* fs.makeDirectory(at("packages/a/node_modules"));
          yield* fs.symlink(
            path.resolve(import.meta.dirname, "../node_modules/effect"),
            at("packages/a/node_modules/effect"),
          );
          const outcome = yield* run(["jsdoc", "check", "--", "effect-tsgo", "tsrs"]);
          expect(outcome.code).toBe(1);
          expect(errorsIn(outcome.stderr)).toEqual(["packages/a/src/Greeter.ts:4 TS377023"]);
        }),
      );

      it.effect("fails naming a compiler that can't run", () =>
        Effect.gen(function* () {
          const { run } = yield* withExamples();
          const outcome = yield* run(["jsdoc", "check", "--", "no-such-compiler"]);
          expect(outcome.code).toBe(1);
          expect(outcome.stderr).toMatch(
            /no-such-compiler exited [1-9]\d* .*vp exec no-such-compiler --version/,
          );
        }),
      );

      it.effect.each([{ compiler: ["effect-tsgo", "tsrs"] }, { compiler: ["no-such-compiler"] }])(
        "with $compiler, leaves no file of its own, nor one a killed run left",
        ({ compiler }) =>
          Effect.gen(function* () {
            const { left, run } = yield* withExamples();
            yield* run(["jsdoc", "check", "--", ...compiler]);
            expect(
              (yield* left("packages/a")).filter((file) => file.startsWith(".rk-docs-")),
            ).toEqual([]);
          }),
      );
    });

    describe("dts check", () => {
      const library = (name: string, json: object = {}) =>
        JSON.stringify({
          name,
          type: "module",
          exports: { "./*": "./dist/*.js" },
          ...json,
        });
      /** A public Library's build, as the compiler leaves it once `stripInternal` has emptied `w.d.ts`. */
      const built = {
        "packages/a/package.json": library("@acme/a"),
        "packages/a/dist/Ask.d.ts": "export declare const ask: () => string;\n",
        "packages/a/dist/internal/w.d.ts": "export {};\n",
      };
      const leak =
        'import type { W } from "./internal/w.ts";\nexport declare const ask: () => W;\n';
      /** A Repo of `files` with this Repo's `tools` linked in, as an install would link them. */
      const withBuild = Effect.fnUntraced(function* (
        files: Readonly<Record<string, string>>,
        tools: ReadonlyArray<string> = [".bin/tsrs"],
      ) {
        const repo = yield* onRealToolchain(files);
        const path = yield* Path.Path;
        for (const tool of tools) {
          const link = repo.at(`node_modules/${tool}`);
          yield* repo.fs.makeDirectory(path.dirname(link), { recursive: true });
          yield* repo.fs.symlink(
            // From this Repo's root, wherever the test links it.
            path.resolve(
              import.meta.dirname,
              "../../../node_modules",
              tool.replace(/^.*node_modules\//, ""),
            ),
            link,
          );
        }
        return repo;
      });

      it.effect("passes on declarations that name nothing the build left out", () =>
        Effect.gen(function* () {
          const { run } = yield* withBuild(built);
          const outcome = yield* run(["dts", "check"]);
          expect(outcome.stderr).toBe("");
          expect(outcome.code).toBe(0);
          expect(outcome.stdout).toBe("[pass] All 2 declaration files in @acme/a typecheck");
        }),
      );

      it.effect("fails on a public declaration that names an @internal type, and says how", () =>
        Effect.gen(function* () {
          const { run } = yield* withBuild({ ...built, "packages/a/dist/Ask.d.ts": leak });
          const outcome = yield* run(["dts", "check"]);
          expect(outcome.code).toBe(1);
          expect(problemsIn(outcome.stderr)).toEqual([
            expect.stringMatching(/^ {2}\[packages\/a\/dist\/Ask\.d\.ts:1:15\]: TS2305 .*'W'/),
          ]);
          expect(outcome.stderr).toContain(
            "likely because W is marked @internal, so the build left it out: make W public, or keep it out of the public declaration, then build again",
          );
        }),
      );

      it.effect("blames no @internal type for any other error", () =>
        Effect.gen(function* () {
          const { run } = yield* withBuild({
            ...built,
            "packages/a/dist/Ask.d.ts":
              "export declare const ask: () => Promise<string, number>;\n",
          });
          const outcome = yield* run(["dts", "check"]);
          expect(outcome.code).toBe(1);
          expect(problemsIn(outcome.stderr)).toEqual([
            expect.stringContaining("[packages/a/dist/Ask.d.ts:1:33]: TS2314"),
          ]);
          expect(outcome.stderr).not.toContain("@internal");
        }),
      );

      it.effect.each([
        {
          form: "a value's type",
          code: 'import * as W from "./internal/w.ts";\nexport declare const ask: typeof W.gone;\n',
          name: "gone",
        },
        {
          form: "a namespace's member",
          code: 'import type * as W from "./internal/w.ts";\nexport declare const ask: W.gone;\n',
          name: "gone",
        },
        {
          form: "a default export",
          code: 'import gone from "./internal/w.ts";\nexport declare const ask: typeof gone;\n',
          name: "the default export",
        },
        {
          form: "a type in the same module",
          code: "export declare const ask: gone;\n",
          name: "gone",
        },
      ])("gives @internal as the likely cause for $form", ({ code, name }) =>
        Effect.gen(function* () {
          const { run } = yield* withBuild({ ...built, "packages/a/dist/Ask.d.ts": code });
          const outcome = yield* run(["dts", "check"]);
          expect(outcome.code).toBe(1);
          expect(outcome.stderr).toContain(`likely because ${name} is marked @internal`);
        }),
      );

      it.effect("doesn't pass when a dependency's syntax error stops the compiler", () =>
        Effect.gen(function* () {
          const { run } = yield* withBuild({
            ...built,
            "packages/a/dist/Ask.d.ts": `import type { Dep } from "dep";\n${leak}export type D = Dep;\n`,
            "packages/a/node_modules/dep/package.json": JSON.stringify({
              name: "dep",
              version: "1.0.0",
              types: "./index.d.ts",
            }),
            "packages/a/node_modules/dep/index.d.ts": "export type Dep = ;\n",
          });
          const outcome = yield* run(["dts", "check"]);
          expect(outcome.code).toBe(1);
          expect(problemsIn(outcome.stderr)).toEqual([
            expect.stringContaining("[packages/a/node_modules/dep/index.d.ts:1:19]: TS1110"),
          ]);
          expect(outcome.stderr).toContain("the compiler checks nothing until this is fixed");
        }),
      );

      it.effect("says how to fix a compiler that can't run", () =>
        Effect.gen(function* () {
          const { at, fs, run } = yield* withBuild(
            { ...built, "node_modules/.bin/tsrs": "#!/bin/sh\nexit 3\n" },
            [],
          );
          // Not executable, it would be passed over for any other tsrs on the PATH.
          yield* fs.chmod(at("node_modules/.bin/tsrs"), 0o755);
          const outcome = yield* run(["dts", "check"]);
          expect(outcome.code).toBe(1);
          expect(outcome.stderr).toContain("tsrs exited 3 without reporting an error it found");
          expect(outcome.stderr).not.toContain("jsdoc check");
        }),
      );

      it.effect("asks for a build of a public Library that has none, and checks the others", () =>
        Effect.gen(function* () {
          const { run } = yield* withBuild({
            ...built,
            "packages/a/dist/Ask.d.ts": leak,
            "packages/b/package.json": library("@acme/b"),
          });
          const outcome = yield* run(["dts", "check"]);
          expect(outcome.code).toBe(1);
          expect(problemsIn(outcome.stderr)).toEqual([
            "  [packages/b/package.json]: has no declarations in dist/ to check",
            expect.stringContaining("[packages/a/dist/Ask.d.ts:1:15]"),
          ]);
        }),
      );

      it.effect("skips private packages and CLIs, whose types never ship", () =>
        Effect.gen(function* () {
          const { run } = yield* withBuild({
            "packages/a/package.json": library("@repo/a", { private: true }),
            "packages/a/dist/Ask.d.ts": leak,
            "packages/tool/package.json": JSON.stringify({
              name: "@acme/tool",
              bin: "./bin/bin.mjs",
              exports: { "./package.json": "./package.json" },
            }),
          });
          const outcome = yield* run(["dts", "check"]);
          expect(outcome.code).toBe(0);
          expect(outcome.stdout).toBe("[pass] No public Libraries to check");
        }),
      );

      it.effect("leaves alone an error in a dependency's own declarations", () =>
        Effect.gen(function* () {
          const { run } = yield* withBuild({
            ...built,
            "packages/a/dist/Ask.d.ts":
              'import type { Dep } from "dep";\nexport declare const ask: () => Dep;\n',
            "packages/a/node_modules/dep/package.json": JSON.stringify({
              name: "dep",
              version: "1.0.0",
              types: "./index.d.ts",
            }),
            "packages/a/node_modules/dep/index.d.ts":
              "export type Dep = string;\nexport type Broken = Missing;\n",
          });
          const outcome = yield* run(["dts", "check"]);
          expect(outcome.stderr).toBe("");
          expect(outcome.code).toBe(0);
        }),
      );

      it.effect.each([
        { where: "root", types: "@types/node" },
        { where: "package", types: "../packages/a/node_modules/@types/node" },
      ])("knows Node's types when the $where has them", ({ types }) =>
        Effect.gen(function* () {
          const { run } = yield* withBuild(
            {
              ...built,
              "packages/a/dist/Ask.d.ts":
                'import type { Stats } from "node:fs";\nexport declare const ask: () => Stats;\n',
            },
            [".bin/tsrs", types],
          );
          const outcome = yield* run(["dts", "check"]);
          expect(outcome.stderr).toBe("");
          expect(outcome.code).toBe(0);
        }),
      );

      it.effect("reports a compiler that isn't installed as a Finding on the settings", () =>
        Effect.gen(function* () {
          const { run } = yield* withBuild(built, []);
          const outcome = yield* run(["dts", "check"]);
          expect(outcome.code).toBe(1);
          expect(problemsIn(outcome.stderr)).toEqual([
            expect.stringContaining('[.rk/settings.json]: "tsCompiler"'),
          ]);
        }),
      );

      it.effect("--json gives the Result, and leaves the package as it was", () =>
        Effect.gen(function* () {
          const { at, left, run } = yield* withBuild(built);
          const before = yield* left("packages/a");
          const outcome = yield* run(["dts", "check", "--json"]);
          expect(JSON.parse(outcome.stdout)).toEqual({
            checked: 2,
            packages: [{ packageName: "@acme/a", packagePath: at("packages/a"), declarations: 2 }],
          });
          expect(yield* left("packages/a")).toEqual(before);
        }),
      );
    });
  });

  describe("colour", () => {
    it.effect("styles a Result's text by meaning on a colour terminal", () =>
      Effect.gen(function* () {
        const { repo } = yield* inMemory();
        const outcome = yield* run(
          repo,
          ["pkg", "rm", "@repo/foo", "--auto-confirm", "--no-install"],
          {
            colors: true,
          },
        );
        expect(outcome.code).toBe(0);
        // A tag is in the colour of the change it reports: a removal is red.
        expect(outcome.stdout).toBe(
          "[\x1b[31mremoved\x1b[39m] \x1b[36m@repo/foo\x1b[39m at \x1b[36mpackages/foo\x1b[39m",
        );
        // What to do next is light blue, apart from the cyan of a name or path.
        expect(outcome.stderr).toBe(
          "[\x1b[38;5;117mnext\x1b[39m] run \x1b[36mvp install\x1b[39m to relink the repo's packages",
        );
      }),
    );

    it.effect("a check that passed is green", () =>
      Effect.gen(function* () {
        const { repo } = yield* inMemory({ files: TestRepo.EMPTY });
        const outcome = yield* run(repo, ["ai-doc", "check"], { colors: true });
        expect(outcome.code).toBe(0);
        expect(outcome.stdout).toBe("[\x1b[32mpass\x1b[39m] No AI docs to check");
      }),
    );

    it.effect("styles a dry run's changes by what they do to the Repo", () =>
      Effect.gen(function* () {
        const { repo } = yield* inMemory();
        const add = [
          "pkg",
          "add",
          "@repo/widget",
          "--kind",
          "library",
          "--visibility",
          "private",
          "--dry-run",
        ];
        const added = yield* run(repo, add, { colors: true });
        expect(added.code).toBe(0);
        const { repo: other } = yield* inMemory();
        const publish = ["pkg", "make-public", "@repo/foo", "--dry-run"];
        const published = yield* run(other, publish, { colors: true });
        expect(published.code).toBe(0);
        const { repo: last } = yield* inMemory();
        const removed = yield* run(last, ["pkg", "rm", "@repo/foo", "--dry-run"], { colors: true });
        expect(removed.code).toBe(0);
        const code = (text: string) => `\x1b[36m${text}\x1b[39m`;
        const green = (text: string) => `\x1b[32m${text}\x1b[39m`;
        const yellow = (text: string) => `\x1b[33m${text}\x1b[39m`;
        const red = (text: string) => `\x1b[31m${text}\x1b[39m`;
        const heading = "[\x1b[38;5;208mdry run\x1b[39m] nothing written. Would:";
        const tools = [`  run    ${code("vp install")}`, `  run    ${code("vp fmt")}`];
        expect(added.stdout.split("\n")).toEqual([
          heading,
          ...["package.json", "tsconfig.json", "README.md", ...TestRepo.STARTER_FILES.library].map(
            (file) => `  ${green("create")} ${code(`packages/widget/${file}`)}`,
          ),
          ...tools,
        ]);
        expect(published.stdout.split("\n")).toEqual([
          heading,
          `  ${yellow("update")} ${code("packages/foo/package.json")}`,
          `  ${green("create")} ${code("packages/foo/tsconfig.build.json")}`,
          ...tools,
        ]);
        expect(removed.stdout.split("\n")).toEqual([
          heading,
          `  ${red("remove")} ${code("packages/foo")}`,
          tools[0],
        ]);
      }),
    );

    it.effect("with colour off, puts no escape code in a Result or its advice", () =>
      Effect.gen(function* () {
        const { repo } = yield* inMemory();
        const outcome = yield* run(repo, [
          "pkg",
          "rm",
          "@repo/foo",
          "--auto-confirm",
          "--no-install",
        ]);
        expect(outcome.code).toBe(0);
        const output = `${outcome.stdout}\n${outcome.stderr}`;
        expect(output).toContain("[removed]");
        expect(output).toContain("[next]");
        expect(output).not.toContain("\x1b[");
      }),
    );
  });

  describe("a repo that can't be loaded", () => {
    it.effect("under --json prints its message on stderr, with stdout empty", () =>
      Effect.gen(function* () {
        const failing: Layer.Layer<Services.Services, Toolchain.UnsupportedPackageManager> =
          Effect.fail(
            Toolchain.UnsupportedPackageManager.make({ root: "/nowhere", supported: ["pnpm"] }),
          ).pipe(Layer.effectContext);
        const { repo } = yield* inMemory();
        const outcome = yield* runIn({ ...repo, layer: failing }, ["pkg", "check", "--json"]).pipe(
          Effect.provideService(FileSystem.FileSystem, repo.disk),
        );
        expect(outcome.code).toBe(1);
        expect(outcome.stdout).toBe("");
        expect(outcome.stderr).toContain(
          "ERROR\n  Could not tell which package manager /nowhere uses; supported: pnpm",
        );
      }),
    );
  });

  describe("a disk that refuses", () => {
    it.effect.each([
      { asks: "the package manager", file: "node_modules/.bin/tsrs" },
      { asks: "the Draft", file: "packages/a/tsconfig.build.json" },
      { asks: "the disk itself", file: "packages/a/src" },
    ])("to say whether a file is there fails naming it, when rk asks $asks", ({ file }) =>
      Effect.gen(function* () {
        const { failNextOnDisk, repo } = yield* inMemory({ files: ONE_EXAMPLE });
        yield* failNextOnDisk({ path: `${root}/${file}`, reason: "PermissionDenied" });
        const outcome = yield* run(repo, ["jsdoc", "check"]);
        expect(outcome.code).toBe(1);
        expect(outcome.stderr).toContain(`ERROR\n  Failed to stat ${file}: `);
      }),
    );

    it.effect.each([
      { command: "jsdoc check", args: ["jsdoc", "check"], folder: "packages/a" },
      { command: "ai-doc clean", args: ["ai-doc", "clean", "--all"], folder: "ai-docs" },
    ])("to list a folder fails naming it: $command", ({ args, folder }) =>
      Effect.gen(function* () {
        const { failNextOnDisk, repo } = yield* inMemory({
          files: { ...ONE_EXAMPLE, ...ROOT_AI_DOCS },
        });
        yield* failNextOnDisk({ path: `${root}/${folder}`, reason: "PermissionDenied" });
        const outcome = yield* run(repo, args);
        expect(outcome.code).toBe(1);
        expect(outcome.stderr).toContain(`ERROR\n  Failed to read ${folder}: `);
      }),
    );

    it.effect("a folder in the system's own temp folder fails saying so, not naming a path", () =>
      Effect.gen(function* () {
        const { failNextOnDisk, repo } = yield* compiled(BUILT);
        yield* failNextOnDisk({ path: "/tmp", reason: "PermissionDenied" });
        const outcome = yield* run(repo, ["dts", "check"]);
        expect(outcome.code).toBe(1);
        expect(outcome.stderr).toContain("ERROR\n  Failed to write the system's temp folder: ");
      }),
    );

    it.effect.each([
      {
        args: ["pkg", "check"],
        refused: { path: `${root}/package.json`, method: "readFile" },
        fails: "Failed to read package.json: ",
      },
      {
        args: ["doctor", "--json"],
        refused: { path: `${root}/package.json`, method: "readFile" },
        fails: "Failed to read package.json: ",
      },
      {
        args: ["init"],
        setUp: false,
        refused: { path: `${root}/package.json`, method: "readFile" },
        fails: "Failed to read package.json: ",
      },
      { args: ["pkg", "check"], refused: { path: root }, fails: `Failed to resolve ${root}: ` },
    ] as const)(
      "something while the Repo loads fails naming it, with stdout empty: $args, $fails",
      ({ args, refused, fails, ...options }) =>
        Effect.gen(function* () {
          const { failNextOnDisk, repo } = yield* inMemory({
            ...options,
            // The real Toolchain is found, so it needs a file that says which.
            files: { ...TestRepo.PACKAGES, [`${root}/pnpm-workspace.yaml`]: "packages: []\n" },
          });
          const templatesDir = yield* TestRepo.templatesIn(root);
          const layer = Services.layer({ templatesDir }).pipe(
            // As it starts to load, and no sooner: finding the root resolves it too.
            Effect.succeed,
            Effect.tap(failNextOnDisk({ reason: "PermissionDenied", ...refused })),
            Layer.unwrap,
            // Loading spawns nothing, so a run that gets past it is a defect.
            Layer.provide(Layer.mock(ChildProcessSpawner.ChildProcessSpawner, {})),
          );
          const outcome = yield* runIn({ ...repo, layer }, args).pipe(
            Effect.provideService(FileSystem.FileSystem, repo.disk),
          );
          expect(outcome.code).toBe(1);
          expect(outcome.stdout).toBe("");
          expect(outcome.stderr).toContain(`ERROR\n  ${fails}`);
        }),
    );

    it.effect.each([
      { error: "names no path", failure: { reason: "Unknown", namesPath: false } },
      { error: "is a rejected argument", failure: { reason: "BadArgument" } },
    ] as const)(
      "something while the Repo loads is a defect, when the error $error",
      ({ failure }) =>
        Effect.gen(function* () {
          const { failNextOnDisk, repo } = yield* inMemory();
          yield* failNextOnDisk({ path: `${root}/package.json`, method: "readFile", ...failure });
          const templatesDir = yield* TestRepo.templatesIn(root);
          const layer = Services.layer({ templatesDir }).pipe(
            Layer.provide(Layer.mock(ChildProcessSpawner.ChildProcessSpawner, {})),
          );
          const exit = yield* runIn({ ...repo, layer }, ["pkg", "check"]).pipe(
            Effect.provideService(FileSystem.FileSystem, repo.disk),
            Effect.exit,
          );
          expect(Exit.isFailure(exit) && Cause.squash(exit.cause)).toMatchObject({
            _tag: "PlatformError",
            reason: { _tag: failure.reason },
          });
          // Its trace says where, though what loads the Repo runs before any handler.
          expect(Exit.isFailure(exit) && Cause.pretty(exit.cause)).toContain(
            "at PackageManager.detect",
          );
        }),
    );

    it.effect("to find the templates repokit ships fails naming their folder", () =>
      Effect.gen(function* () {
        const { repo } = yield* inMemory();
        const layer = Layer.merge(
          Layer.succeedContext(repo.services),
          Templates.layer({ templatesDir: "/nowhere" }),
        );
        const outcome = yield* runIn({ ...repo, layer }, ["pkg", "check"]).pipe(
          Effect.provideService(FileSystem.FileSystem, repo.disk),
        );
        expect(outcome.code).toBe(1);
        expect(outcome.stderr).toContain("ERROR\n  Failed to resolve /nowhere: ");
      }),
    );
  });

  describe("paths", () => {
    it.effect("in an error, show relative to the Repo root, wherever the run started", () =>
      Effect.gen(function* () {
        const { repo } = yield* inMemory({ files: LINKED });
        const outcome = yield* run(repo, ["pkg", "rm", "@acme/b", "--auto-confirm"], {
          cwd: "/repo/packages",
        });
        expect(outcome.code).toBe(1);
        expect(outcome.stdout).toBe("");
        expect(outcome.stderr).toContain("\n  packages/a/package.json (dependencies)");
      }),
    );
  });

  describe("--help", () => {
    it.effect.each([
      { args: ["pkg"], example: "rk pkg make-public @repo/widget" },
      {
        args: ["pkg", "add"],
        example: "rk pkg add @acme/widget --kind library --visibility public",
      },
      { args: ["dep"], example: "rk dep rm @repo/widget @repo/core" },
      { args: ["dep", "add"], example: "rk dep add @repo/widget @repo/core" },
      { args: ["dep", "rm"], example: "rk dep rm @repo/widget @repo/core --auto-confirm" },
      { args: ["pkg", "make-public"], example: "rk pkg make-public @repo/widget" },
      { args: ["init"], example: "rk init --private-scope @repo --public-scope @acme" },
      { args: ["config"], example: "rk config --public-scope @acme" },
      { args: ["pkg", "check"], example: "rk pkg check --fix" },
      { args: ["ai-doc"], example: "rk ai-doc check" },
      {
        args: ["ai-doc", "area"],
        example:
          'rk ai-doc area add finance --purpose "invoices and tax. Open for anything about money."',
      },
      { args: ["ai-doc", "area", "add"], example: "--dry-run" },
      { args: ["ai-doc", "area"], example: "rk ai-doc area rm finance" },
      { args: ["ai-doc", "area", "rm"], example: "rk ai-doc area rm finance --auto-confirm" },
      { args: ["ai-doc", "check"], example: "rk ai-doc check --json" },
      { args: ["md"], example: "rk md check" },
      { args: ["md", "check"], example: "rk md check --json" },
      { args: ["lint"], example: "rk lint check" },
      { args: ["lint", "check"], example: "rk lint check --json" },
      { args: ["ai-doc", "clean"], example: "rk ai-doc clean --all --dry-run" },
      { args: ["doctor"], example: "rk doctor --fix" },
      { args: ["pkg", "rm"], example: "rk pkg rm @repo/widget --auto-confirm" },
    ])("`$args --help` shows an example invocation", ({ args, example }) =>
      Effect.gen(function* () {
        const { repo } = yield* inMemory();
        const outcome = yield* run(repo, [...args, "--help"]);
        expect(outcome.code).toBe(0);
        expect(outcome.stdout).toContain(example);
      }),
    );

    it.effect("of the root lists its commands, and no examples", () =>
      Effect.gen(function* () {
        const { repo } = yield* inMemory();
        const outcome = yield* run(repo, ["--help"]);
        expect(outcome.code).toBe(0);
        expect(outcome.stdout).toContain("Manage the repo's packages");
        expect(outcome.stdout).not.toContain("EXAMPLES");
      }),
    );

    it.effect("commands that install say how to skip it", () =>
      Effect.gen(function* () {
        const { repo } = yield* inMemory();
        for (const command of ["add", "make-public", "rm"]) {
          const { stdout } = yield* run(repo, ["pkg", command, "--help"]);
          expect(stdout).toContain("--no-install");
        }
      }),
    );

    it.effect("lists only the built-in flags this CLI supports", () =>
      Effect.gen(function* () {
        const { repo } = yield* inMemory();
        const { stdout: help } = yield* run(repo, ["pkg", "rm", "--help"]);
        expect(help).toContain("--help");
        expect(help).toContain("--version");
        expect(help).not.toContain("--wizard");
        expect(help).not.toContain("--log-level");
      }),
    );
  });
});

const FileNames = Schema.Array(Schema.String);

/** What `fakeCompiler` reads of a `tsconfig.json`. */
const CompilerConfig = Schema.fromJsonString(
  Schema.Struct({
    files: Schema.optionalKey(FileNames),
    include: Schema.optionalKey(FileNames),
  }),
);

/**
 * A compiler for a Repo in memory, whose files no real one can read. It takes a
 * run as tsc does, reads the config given with `-p` and the files that config
 * names from the disk the test runs on, and prints what it finds as tsc does
 * under `--pretty false`.
 *
 * **It isn't a typechecker.** It knows one rule, that a number isn't a
 * `string`, and looks for it as text: a line that declares a variable as a
 * `string` and ends in the number it is given, such as `WRONG_EXAMPLE`.
 * Everything else passes, a syntax error or an import of nothing included, and
 * it reads neither the config's other options nor the config that one extends. The rule is chosen
 * for these tests: it is what is wrong with the file `dts check` plants to prove
 * the compiler ran, and it is enough to put an error in an example.
 *
 * What only a real compiler finds is tested on the real toolchain, above, and a
 * test there holds this one to what the real one prints.
 */
const fakeCompiler = Effect.fnUntraced(function* (tool) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const [, project] = Array.dropWhile(tool, (word) => word !== "-p");
  if (project === undefined) {
    return yield* Effect.die(new Error(`fakeCompiler needs a config, after -p: ${tool.join(" ")}`));
  }
  const dir = path.dirname(project);
  const { files = [], include = [] } = yield* Schema.decodeEffect(CompilerConfig)(
    yield* fs.readFileString(project),
  );
  const included = yield* Effect.forEach(include, (pattern) => fs.glob(pattern, { root: dir }));
  const errors = yield* Effect.forEach([...files, ...included.flat()], (name) => {
    const file = path.resolve(dir, name);
    // As tsc names a file: from the folder it runs in, the Repo's root.
    const named = path.relative(root, file);
    return Effect.map(fs.readFileString(file), (text) =>
      text.split("\n").flatMap((line, index) => {
        const declared = /^(.*\b(?:const|let|var)\s+)\w+\s*:\s*string\s*=\s*-?\d+;?$/.exec(line);
        if (declared === null) return [];
        const [, before = ""] = declared;
        return [
          `${named}(${index + 1},${before.length + 1}): error TS2322: Type 'number' is not assignable to type 'string'.\n`,
        ];
      }),
    );
  });
  const output = errors.flat().join("");
  return { output, exitCode: output === "" ? 0 : 2 };
  // A config or a file that isn't there is a mistake in the test, or in what `rk` wrote.
}, Effect.orDie) satisfies TestToolchain.Exec;
