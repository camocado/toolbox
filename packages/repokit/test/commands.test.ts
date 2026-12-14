import { NodeServices } from "@effect/platform-node";
import { describe, expect, it } from "@effect/vitest";
import {
  Cause,
  ConfigProvider,
  Console,
  Effect,
  Exit,
  FileSystem,
  Layer,
  Option,
  Path,
  PlatformError,
  Queue,
  Ref,
  Runtime,
  Schema,
  Stdio,
  Terminal,
} from "effect";
import { CliError, Command, TerminalCapabilities } from "effect/cli";
import { ChildProcessSpawner } from "effect/process";
import { TestConsole } from "effect/testing";
import { rk } from "@camocado/repokit";
import * as CliKit from "@camocado/clikit/CliKit";
import type * as Change from "@camocado/clikit/Change";
import * as Draft from "@camocado/clikit/Draft";
import * as Findings from "@camocado/clikit/Findings";
import { TestDraft } from "@camocado/clikit/testing";
import { ProcessExited } from "@camocado/clikit/CliKitError";
import type * as Model from "#src/internal/repo/model";
import * as Plan from "#src/internal/repo/plan";
import * as RepoError from "#src/internal/repo/repo-error";
import * as Settings from "#src/internal/repo/settings";
import type * as Template from "@camocado/clikit-repo/Template";
import * as Repo from "#src/internal/repo/repo";

/**
 * The CLI as `bin.ts` runs it, over a stub repo, so these test its own
 * decisions: when to prompt, refuse, apply, print or install, what reaches
 * stdout and stderr, and the exit code. stdin is not a terminal unless a test
 * says so, as under an agent or the task runner.
 */

/**
 * Guards the package boundary: `src/internal`, where the commands live, must
 * stay unreachable from outside. If the `exports` map ever stops blocking it,
 * this suppression becomes unused and `vpr check` fails. Type-only, so nothing
 * resolves at runtime.
 */
// @ts-expect-error internals are not importable across the package boundary
export type BoundaryGuard = typeof import("@camocado/repokit/internal/commands/pkg");

const root = "/repo";

const SETTINGS_FILE = "/repo/.rk/settings.json";

/** The settings file of a Repo that is set up. */
const SET_UP = {
  [SETTINGS_FILE]:
    '{ "privateScope": "@repo", "publicScope": "@acme", "workspaces": ["packages/*"], "tsCompilerCommand": ["effect-tsgo", "tsrs"] }\n',
};

/** The files the stub Repo's Draft starts with. */
const FILES = {
  ...SET_UP,
  "/repo/package.json": "old",
  "/repo/tsconfig.json": "old",
  "/repo/packages/foo/package.json": "old",
  "/repo/packages/a/package.json": "old",
  "/repo/templates/t/README.md": "old",
};

/** A stub planner: it holds `changes` in the run's Draft, queues `tools`, and returns `plan`. */
const planning =
  <A>(
    plan: A,
    changes: ReadonlyArray<Change.Change>,
    tools: ReadonlyArray<string> = ["vp install", "vp fmt"],
  ) =>
  ({ install }: Repo.InstallOption) =>
    Effect.gen(function* () {
      const draft = yield* Draft.Draft;
      for (const change of changes) {
        yield* change._tag === "Copy"
          ? draft.copy(change.from, change.to)
          : change._tag === "Remove"
            ? draft.remove(change.path)
            : draft.writeFileString(change.path, "{}");
      }
      for (const tool of tools) {
        yield* draft.afterCommitAction(tool, Effect.void, { leaveToUser: !install });
      }
      return plan;
    });

const plannedRemove: Plan.Remove = {
  packageName: "@repo/foo",
  packagePath: "/repo/packages/foo",
  wasPublic: false,
};
const removeChanges: ReadonlyArray<Change.Change> = [
  { _tag: "Remove", path: "/repo/packages/foo" },
  { _tag: "Update", path: "/repo/tsconfig.json" },
];

const template: Template.Template = {
  dir: "/repo/packages/repokit/templates/pkg-effect",
  files: new Map(),
  skipped: [],
};

const plannedCreate: Plan.Create = {
  packageName: "@acme/widget",
  packagePath: "/repo/packages/widget",
};
const createChanges: ReadonlyArray<Change.Change> = [
  { _tag: "Create", path: "/repo/packages/widget/package.json" },
];

/** What a dependency plan changes by default: `@acme/a`'s manifest. */
const dependencyChanges: ReadonlyArray<Change.Change> = [
  { _tag: "Update", path: "/repo/packages/a/package.json" },
];

/** What `dep add` plans by default: `@acme/b` added to `@acme/a`, both public. */
const plannedAddDependency = (input: Plan.AddDependencyInput): Plan.AddDependency => ({
  target: { packageName: input.target, packagePath: "/repo/packages/a" },
  targetVisibility: "public",
  dependency: input.dependency,
  dependencyVisibility: "public",
  change: Plan.AddChange.cases.Added.make({ field: input.field }),
});

/** What `dep rm` plans by default: `@acme/b` removed from `@acme/a`'s dependencies. */
const plannedRemoveDependency = (input: Plan.RemoveDependencyInput): Plan.RemoveDependency => ({
  target: { packageName: input.target, packagePath: "/repo/packages/a" },
  targetVisibility: "public",
  dependency: input.dependency,
  change: Plan.RemoveChange.cases.Removed.make({ fields: ["dependencies"] }),
});

/** A package as the stub Repo lists it, in `dir` under the root. */
const listedAt = (packageName: string, dir: string): Model.ListedPackage => ({
  packageName,
  packagePath: `${root}/${dir}`,
});

/** What a planner fails with for a name no managed package has. */
const unknownPackage = (packageName: string) =>
  new RepoError.UnknownPackage({ packageName, where: "packages/*", available: [] });

/** A stub Repo, with the Draft its commands commit. */
interface Stub {
  readonly service: Repo.Service;
  readonly draft: Draft.Service;
}

/**
 * A stub Repo that records what its commands asked of it and what they
 * committed: each commit that wrote or ran something.
 */
const stub = Effect.fnUntraced(function* (
  options: {
    /** Replaces the matching methods of the stub. */
    readonly overrides?: Partial<Repo.Service>;
  } = {},
) {
  const commits = yield* Ref.make<ReadonlyArray<Draft.Committed>>([]);
  const memory = yield* Effect.provide(Draft.Draft, TestDraft.layer({ files: FILES }));
  const draft = Draft.Draft.of({
    ...memory,
    commit: Effect.tap(memory.commit, (committed) =>
      committed.dryRun || committed.changes.length === 0
        ? Effect.void
        : Ref.update(commits, (all) => [...all, committed]),
    ),
  });
  /** The scope each `planCreate` call's name was given in. */
  const nameScopes = yield* Ref.make<ReadonlyArray<string | undefined>>([]);
  /** The folder each `planCreate` call was given. */
  const folders = yield* Ref.make<ReadonlyArray<string>>([]);
  const unused = Effect.die("not used by this test");
  const service = Repo.Repo.of({
    root,
    templates: Effect.succeed(["pkg-effect"]),
    template: () => Effect.succeed(template),
    scopesInUse: Effect.succeed({ private: Option.none(), public: Option.none() }),
    installedCompiler: Effect.succeedNone,
    manageablePatterns: Effect.succeed(["apps/*", "packages/*"]),
    privatePackages: Effect.succeed([]),
    removablePackages: Effect.succeed([listedAt("@repo/foo", "packages/foo")]),
    check: unused,
    planCreate: ({ name, folder, install }) =>
      Ref.update(nameScopes, (all) => [...all, name.scope]).pipe(
        Effect.andThen(Ref.update(folders, (all) => [...all, folder])),
        Effect.andThen(planning(plannedCreate, createChanges)({ install })),
      ),
    planMakePublic: () => unused,
    planRemove: planning(plannedRemove, removeChanges),
    dependencyTargets: Effect.succeed([
      listedAt("@acme/a", "packages/a"),
      listedAt("@acme/b", "packages/b"),
    ]),
    addableDependencies: () => Effect.succeed([listedAt("@acme/b", "packages/b")]),
    removableDependencies: () => Effect.succeed([listedAt("@acme/b", "packages/b")]),
    planAddDependency: (input) => planning(plannedAddDependency(input), dependencyChanges)(input),
    planRemoveDependency: (input) =>
      planning(plannedRemoveDependency(input), dependencyChanges)(input),
    checkExamples: () =>
      Effect.succeed({
        packages: [
          { packageName: "@acme/a", packagePath: "/repo/packages/a", examples: 3 },
          { packageName: "@acme/b", packagePath: "/repo/packages/b", examples: 1 },
        ],
        failures: [],
      }),
    ...options.overrides,
  });
  return {
    commits: Ref.get(commits),
    nameScopes: Ref.get(nameScopes),
    folders: Ref.get(folders),
    repo: { service, draft } satisfies Stub,
  };
});

/** What a run sees of the machine. stdin is not a terminal unless a test says so. */
interface Machine {
  /** stdin and stdout are terminals, so a prompt can be answered. */
  readonly terminal?: boolean;
  /** The terminal's input ends at the first prompt, as on Ctrl-C. */
  readonly cancelled?: boolean;
  /** The keys a person presses at the terminal's prompts, in order. */
  readonly keys?: ReadonlyArray<Terminal.UserInput>;
  /** The terminal shows colour. */
  readonly colors?: boolean;
  /** The directory the run starts in; the repo root unless a test says otherwise. */
  readonly cwd?: string;
  /** The Draft the run works on; the stub Repo's own unless a test reads what is in it. */
  readonly draft?: Draft.Service;
}

/** A terminal whose input has already ended: what a prompt sees on Ctrl-C. */
const cancellingTerminal = Layer.succeed(
  Terminal.Terminal,
  Terminal.make({
    columns: Effect.succeed(80),
    rows: Effect.succeed(24),
    size: Effect.die("not used by this test"),
    readInput: Effect.gen(function* () {
      const input = yield* Queue.make<Terminal.UserInput, Cause.Done>();
      yield* Queue.end(input);
      return input;
    }),
    readLine: Effect.fail(new Terminal.QuitError({})),
    display: () => Effect.void,
  }),
);

/** A key pressed at a prompt, by its name, such as `return`. */
const press = (name: string, modifiers: { readonly ctrl?: boolean } = {}): Terminal.UserInput => ({
  input: Option.none(),
  key: { name, ctrl: modifiers.ctrl ?? false, meta: false, shift: false },
});
const ENTER = press("return");
const DOWN = press("down");
const SPACE = press("space");

/** The answer a prompt starts at cleared, `text` typed in its place, then Enter. */
const answer = (text: string): ReadonlyArray<Terminal.UserInput> => [
  press("u", { ctrl: true }),
  ...Array.from(text, (char) => ({
    input: Option.some(char),
    key: { name: char, ctrl: false, meta: false, shift: false },
  })),
  ENTER,
];

/** A terminal a person answers by pressing `keys`, whose input then ends, so one more question exits 130. */
const answeringTerminal = (keys: ReadonlyArray<Terminal.UserInput>) =>
  Layer.effect(
    Terminal.Terminal,
    Effect.gen(function* () {
      const input = yield* Queue.make<Terminal.UserInput, Cause.Done>();
      yield* Queue.offerAll(input, keys);
      yield* Queue.end(input);
      return Terminal.make({
        columns: Effect.succeed(80),
        rows: Effect.succeed(24),
        size: Effect.die("not used by this test"),
        readInput: Effect.succeed(input),
        readLine: Effect.die("not used by this test"),
        display: () => Effect.void,
      });
    }),
  );

/** The platform's paths, with `cwd` as the current directory. */
const pathsFrom = (cwd: string) =>
  Layer.effect(
    Path.Path,
    Effect.map(Path.Path, (path) =>
      Path.make({ ...path, resolve: (...segments) => path.resolve(cwd, ...segments) }),
    ),
  ).pipe(Layer.provide(Path.layer));

/**
 * A disk with a Repo at `/repo`, as far as finding the root goes: the stub
 * repo reads nothing else from it.
 */
const repoOnDisk = FileSystem.layerNoop({
  exists: (file) => Effect.succeed(file === `${root}/${Repo.ROOT_MARKER}`),
  realPath: (file) => Effect.succeed(file),
});

/** Node, with `args` as the command line, on the machine `machine` describes. */
const platform = (args: ReadonlyArray<string>, machine: Machine) =>
  Layer.mergeAll(
    NodeServices.layer,
    repoOnDisk,
    pathsFrom(machine.cwd ?? root),
    machine.cancelled === true ? cancellingTerminal : Layer.empty,
    machine.keys === undefined ? Layer.empty : answeringTerminal(machine.keys),
    Stdio.layerTest({ args: Effect.succeed(args) }),
    ConfigProvider.layer(ConfigProvider.fromUnknown({})),
    Layer.succeed(TerminalCapabilities.TerminalCapabilities, {
      canColor: machine.colors ?? false,
      canAnimate: false,
      canPrompt: machine.terminal ?? machine.keys !== undefined,
    }),
  );

/** The exit code the process would end with, as Effect's runtime decides it. */
const exitCodeOf = <E>(exit: Exit.Exit<void, E>) => {
  let code = 0;
  // `defaultTeardown` hands the code to its callback synchronously.
  Runtime.defaultTeardown(exit, (exitCode) => (code = exitCode));
  return code;
};

const draftOf = ({ draft }: Machine) =>
  draft === undefined ? TestDraft.layer({ files: SET_UP }) : Layer.succeed(Draft.Draft, draft);

/** Run the CLI on `args` over `layer`, started as `bin.ts` starts it. */
const runIn = <
  E,
  RIn extends FileSystem.FileSystem | Path.Path | CliKit.Root | Stdio.Stdio = never,
>(
  layer: Layer.Layer<Repo.Repo, E, RIn>,
  args: ReadonlyArray<string>,
  machine: Machine = {},
) =>
  Command.run(rk.pipe(Command.provide(Layer.merge(layer, draftOf(machine))), CliKit.withRunMode), {
    version: "0.0.0",
  }).pipe(
    Effect.provide(
      Layer.provideMerge(CliKit.layer({ rootMarker: Repo.ROOT_MARKER }), platform(args, machine)),
    ),
    Effect.exit,
    Effect.map(exitCodeOf),
  );

const stdoutLines = Effect.map(TestConsole.logLines, (lines) => lines.map(String));
const stderrLines = Effect.map(TestConsole.errorLines, (lines) => lines.map(String));
/** stderr as one string: where a failure's message goes, under `--json` too. */
const stderr = Effect.map(stderrLines, (lines) => lines.join("\n"));
/**
 * Run `effect`, keeping its output as a terminal shows it: stdout and stderr
 * in the order written, each line marked with its stream.
 */
const interleaved = Effect.fnUntraced(function* <A, E, R>(effect: Effect.Effect<A, E, R>) {
  const written: Array<string> = [];
  const console = yield* Console.consoleWith(Effect.succeed);
  const recording: Console.Console = {
    ...console,
    log: (...args) => {
      written.push(`stdout ${args.join(" ")}`);
      console.log(...args);
    },
    error: (...args) => {
      written.push(`stderr ${args.join(" ")}`);
      console.error(...args);
    },
  };
  const value = yield* effect.pipe(Effect.provideService(Console.Console, recording));
  return { value, written };
});

/** stdout as the one JSON value `--json` prints: a test fails unless stdout is exactly one value. */
const json = Effect.map(stdoutLines, (lines): unknown => {
  expect(lines).toHaveLength(1);
  return JSON.parse(lines[0] ?? "");
});

/** Run the CLI on `args` over the stub repo. */
const run = (repo: Stub, args: ReadonlyArray<string>, machine: Machine = {}) =>
  runIn(Layer.succeed(Repo.Repo, repo.service), args, { draft: repo.draft, ...machine });

/** A Draft of `files` alone, and what is in the settings file. */
const draftWith = Effect.fnUntraced(function* (files: Record<string, string>) {
  const draft = yield* Effect.provide(Draft.Draft, TestDraft.layer({ files }));
  return { draft, settings: draft.readFileString(SETTINGS_FILE) };
});

/** A settings file laid out by hand, with a comment and a key `rk` doesn't know. */
const handWritten = (publicScope: string) =>
  `{\n\t// ours\n\t"publicScope": "${publicScope}",\n\t"privateScope": "@repo",\n\t"workspaces": ["packages/*"],\n\t"tsCompilerCommand": ["effect-tsgo", "tsrs"],\n\t"later": [1]\n}\n`;

describe("init", () => {
  /** A stub Repo whose packages use `@found` privately and `@published` publicly, with `tsgo` installed. */
  const withSuggestions = stub({
    overrides: {
      scopesInUse: Effect.succeed({
        private: Option.some(Settings.Scope.make("@found")),
        public: Option.some(Settings.Scope.make("@published")),
      }),
      installedCompiler: Effect.succeedSome(["tsgo"]),
    },
  });
  const flags = [
    ...["--private-scope", "@repo", "--public-scope", "@acme"],
    ...["--workspaces", "packages/*", "--ts-compiler-command", "effect-tsgo tsrs"],
  ];
  const created = `{
  "$schema": "../node_modules/@camocado/repokit/settings.schema.json",
  "privateScope": "@repo",
  "publicScope": "@acme",
  "workspaces": ["packages/*"],
  "tsCompilerCommand": ["effect-tsgo", "tsrs"]
}
`;

  it.effect("with every flag and no terminal, writes the settings file and says what is set", () =>
    Effect.gen(function* () {
      const { repo } = yield* stub();
      const { draft, settings } = yield* draftWith({});
      expect(yield* run(repo, ["init", ...flags], { draft })).toBe(0);
      expect(yield* settings).toBe(created);
      expect(yield* stdoutLines).toEqual([
        "[Created] .rk/settings.json",
        "    privateScope      @repo",
        "    publicScope       @acme",
        "    workspaces        packages/*",
        "    tsCompilerCommand effect-tsgo tsrs",
      ]);
    }),
  );

  it.effect("adds the @ a scope was given without, and refuses a malformed one", () =>
    Effect.gen(function* () {
      const { repo } = yield* stub();
      const { draft, settings } = yield* draftWith({});
      const given = (scope: string) => [
        ...["init", "--private-scope", scope, "--public-scope", "acme"],
        ...["--workspaces", "packages/*", "--ts-compiler-command", "effect-tsgo tsrs"],
      ];
      expect(yield* run(repo, given("Bad Scope"), { draft })).toBe(1);
      expect(yield* stderr).toContain("Bad Scope is not a valid scope");
      expect(yield* draft.exists(SETTINGS_FILE)).toBe(false);
      expect(yield* run(repo, given("repo"), { draft })).toBe(0);
      expect(yield* settings).toBe(created);
    }),
  );

  it.effect(
    "at a terminal, suggests what is in use, installed or in the workspace: Enter takes each",
    () =>
      Effect.gen(function* () {
        const { repo } = yield* withSuggestions;
        const { draft, settings } = yield* draftWith({});
        expect(yield* run(repo, ["init"], { draft, keys: [ENTER, ENTER, ENTER, ENTER] })).toBe(0);
        expect(JSON.parse(yield* settings)).toMatchObject({
          privateScope: "@found",
          publicScope: "@published",
          workspaces: ["apps/*", "packages/*"],
          tsCompilerCommand: ["tsgo"],
        });
      }),
  );

  it.effect("at a terminal, takes a typed answer, asking again for a malformed one", () =>
    Effect.gen(function* () {
      const { repo } = yield* withSuggestions;
      const { draft, settings } = yield* draftWith({});
      const keys = [...answer("No Spaces"), ...answer("@repo"), ...answer("acme")].concat(
        // Every pattern starts picked: past the two bulk choices, apps/* is the one to drop.
        ...[[DOWN, DOWN, SPACE, ENTER], answer("  "), answer(" effect-tsgo  tsrs ")],
      );
      expect(yield* run(repo, ["init"], { draft, keys })).toBe(0);
      expect(yield* settings).toBe(created);
    }),
  );

  it.effect("again at a terminal, starts at the current answers: Enter alone changes nothing", () =>
    Effect.gen(function* () {
      const { repo } = yield* withSuggestions;
      const { draft, settings } = yield* draftWith(SET_UP);
      expect(yield* run(repo, ["init"], { draft, keys: [ENTER, ENTER, ENTER, ENTER] })).toBe(0);
      expect(yield* settings).toBe(SET_UP[SETTINGS_FILE]);
      expect(yield* stdoutLines).toEqual([
        "[Unchanged] .rk/settings.json",
        "    privateScope      @repo",
        "    publicScope       @acme",
        "    workspaces        packages/*",
        "    tsCompilerCommand effect-tsgo tsrs",
      ]);
    }),
  );

  it.effect("again at a terminal, Enter keeps a compiler argument that has a space", () =>
    Effect.gen(function* () {
      const { repo } = yield* withSuggestions;
      const contents =
        '{ "privateScope": "@repo", "publicScope": "@acme", "workspaces": ["packages/*"], "tsCompilerCommand": ["my compiler", "-x"] }\n';
      const { draft, settings } = yield* draftWith({ [SETTINGS_FILE]: contents });
      expect(yield* run(repo, ["init"], { draft, keys: [ENTER, ENTER, ENTER, ENTER] })).toBe(0);
      expect(yield* settings).toBe(contents);
    }),
  );

  it.effect("refuses a Workspace pattern it doesn't offer, listing those it does", () =>
    Effect.gen(function* () {
      const { repo } = yield* stub();
      const { draft } = yield* draftWith({});
      const given = flags.map((flag) => (flag === "packages/*" ? "scratchpad" : flag));
      expect(yield* run(repo, ["init", ...given], { draft })).toBe(1);
      expect(yield* stderr).toContain("scratchpad");
      expect(yield* stderr).toContain("Available: apps/*, packages/*");
      expect(yield* draft.exists(SETTINGS_FILE)).toBe(false);
    }),
  );

  it.effect("at a terminal, won't take no Workspace pattern at all", () =>
    Effect.gen(function* () {
      const { repo } = yield* stub();
      const { draft, settings } = yield* draftWith(SET_UP);
      // packages/* alone starts picked. Dropping it can't be submitted, until apps/* is picked.
      const keys = [ENTER, ENTER, DOWN, DOWN, DOWN, SPACE, ENTER, press("up"), SPACE, ENTER, ENTER];
      expect(yield* run(repo, ["init"], { draft, keys })).toBe(0);
      expect(JSON.parse(yield* settings).workspaces).toEqual(["apps/*"]);
    }),
  );

  it.effect("in a workspace with no wildcard pattern, fails saying there is none to manage", () =>
    Effect.gen(function* () {
      const { repo } = yield* stub({ overrides: { manageablePatterns: Effect.succeed([]) } });
      const { draft } = yield* draftWith({});
      const scopes = ["--private-scope", "@repo", "--public-scope", "@acme"];
      expect(yield* run(repo, ["init", ...scopes], { draft })).toBe(1);
      expect(yield* stderr).toContain("No Workspace patterns with a wildcard found");
    }),
  );

  it.effect("again at a terminal, Enter keeps the order the patterns were written in", () =>
    Effect.gen(function* () {
      const { repo } = yield* stub();
      const contents = SET_UP[SETTINGS_FILE].replace('["packages/*"]', '["packages/*", "apps/*"]');
      const { draft, settings } = yield* draftWith({ [SETTINGS_FILE]: contents });
      const keys = [ENTER, ENTER, ENTER, ENTER];
      expect(yield* run(repo, ["init"], { draft, keys })).toBe(0);
      expect(yield* settings).toBe(contents);
    }),
  );

  it.effect("again at a terminal, Enter keeps a pattern the workspace no longer has", () =>
    Effect.gen(function* () {
      const { repo } = yield* stub();
      const contents = SET_UP[SETTINGS_FILE].replace('["packages/*"]', '["packages/*", "gone/*"]');
      const { draft, settings } = yield* draftWith({ [SETTINGS_FILE]: contents });
      const keys = [ENTER, ENTER, ENTER, ENTER];
      expect(yield* run(repo, ["init"], { draft, keys })).toBe(0);
      expect(yield* settings).toBe(contents);
    }),
  );

  it.effect("again with a flag, changes only its setting, and keeps the rest of the file", () =>
    Effect.gen(function* () {
      const { repo } = yield* withSuggestions;
      const { draft, settings } = yield* draftWith({ [SETTINGS_FILE]: handWritten("@acme") });
      expect(yield* run(repo, ["init", "--public-scope", "@other"], { draft })).toBe(0);
      expect(yield* settings).toBe(handWritten("@other"));
      expect(yield* stdoutLines).toContain("[Updated] .rk/settings.json");
    }),
  );

  it.effect("without a terminal, a setting neither given nor set fails naming its flag", () =>
    Effect.gen(function* () {
      // A scope in use is only ever suggested: nobody confirmed it here.
      const { repo } = yield* withSuggestions;
      const { draft } = yield* draftWith({});
      expect(yield* run(repo, ["init"], { draft })).toBe(1);
      expect(yield* stderr).toContain(
        "so pass --private-scope\n  rk init --private-scope <scope> --public-scope <scope> --workspaces <pattern>... --ts-compiler-command <command>",
      );
      expect(yield* run(repo, ["init", "--private-scope", "@repo"], { draft })).toBe(1);
      expect(yield* stderr).toContain(
        "so pass --public-scope\n  rk init --private-scope @repo --public-scope <scope> --workspaces <pattern>... --ts-compiler-command <command>",
      );
      // So are the patterns in the workspace, and an installed compiler.
      const scopes = ["--private-scope", "@repo", "--public-scope", "@acme"];
      expect(yield* run(repo, ["init", ...scopes], { draft })).toBe(1);
      expect(yield* stderr).toContain("so pass --workspaces. Available: apps/*, packages/*\n");
      const given = [...scopes, "--workspaces", "packages/*"];
      expect(yield* run(repo, ["init", ...given], { draft })).toBe(1);
      expect(yield* stderr).toContain("so pass --ts-compiler-command\n");
      expect(yield* draft.exists(SETTINGS_FILE)).toBe(false);
    }),
  );

  it.effect("when the packages can't be listed, only goes without a suggestion", () =>
    Effect.gen(function* () {
      const { repo } = yield* stub({
        overrides: {
          scopesInUse: Effect.fail(new ProcessExited({ command: "vp pm ls", exitCode: 1 })),
        },
      });
      const { draft, settings } = yield* draftWith({});
      expect(yield* run(repo, ["init"], { draft })).toBe(1);
      expect(yield* stderr).toContain("so pass --private-scope");
      const keys = [...answer("@repo"), ...answer("@acme"), ...answer("effect-tsgo tsrs")];
      const given = ["--workspaces", "packages/*"];
      expect(yield* run(repo, ["init", ...given], { draft, keys })).toBe(0);
      expect(yield* settings).toBe(created);
    }),
  );

  it.effect("in a file missing one setting, needs only that one given", () =>
    Effect.gen(function* () {
      const { repo } = yield* stub();
      const { draft, settings } = yield* draftWith({
        [SETTINGS_FILE]:
          '{ "privateScope": "@repo", "workspaces": ["libs/*"], "tsCompilerCommand": ["tsgo"] }\n',
      });
      expect(yield* run(repo, ["init"], { draft })).toBe(1);
      expect(yield* stderr).toContain("so pass --public-scope");
      expect(yield* run(repo, ["init", "--public-scope", "@acme"], { draft })).toBe(0);
      expect(JSON.parse(yield* settings)).toEqual({
        privateScope: "@repo",
        publicScope: "@acme",
        workspaces: ["libs/*"],
        tsCompilerCommand: ["tsgo"],
      });
    }),
  );

  it.effect("--dry-run --json gives the settings as a Result, and writes nothing", () =>
    Effect.gen(function* () {
      const { repo } = yield* stub();
      const { draft } = yield* draftWith({});
      expect(yield* run(repo, ["init", ...flags, "--dry-run", "--json"], { draft })).toBe(0);
      expect(yield* json).toEqual({
        dryRun: true,
        changes: [{ _tag: "Create", path: SETTINGS_FILE }],
        runs: [],
        userRuns: [],
        path: SETTINGS_FILE,
        settings: {
          privateScope: "@repo",
          publicScope: "@acme",
          workspaces: ["packages/*"],
          tsCompilerCommand: ["effect-tsgo", "tsrs"],
        },
      });
      expect(yield* draft.exists(SETTINGS_FILE)).toBe(false);
    }),
  );

  it.effect("--dry-run shows what it would write", () =>
    Effect.gen(function* () {
      const { repo } = yield* stub();
      const { draft } = yield* draftWith({});
      expect(yield* run(repo, ["init", ...flags, "--dry-run"], { draft })).toBe(0);
      expect(yield* stdoutLines).toEqual([
        "[Dry run] nothing written. Would:",
        "  create .rk/settings.json",
        "    privateScope      @repo",
        "    publicScope       @acme",
        "    workspaces        packages/*",
        "    tsCompilerCommand effect-tsgo tsrs",
      ]);
    }),
  );
});

describe("config", () => {
  it.effect("with a flag, changes only its setting, and keeps the rest of the file", () =>
    Effect.gen(function* () {
      const { repo } = yield* stub();
      const { draft, settings } = yield* draftWith({ [SETTINGS_FILE]: handWritten("@acme") });
      expect(yield* run(repo, ["config", "--public-scope", "@other"], { draft })).toBe(0);
      expect(yield* settings).toBe(handWritten("@other"));
      expect(yield* stdoutLines).toEqual([
        "[Updated] .rk/settings.json",
        "    privateScope      @repo",
        "    publicScope       @other",
        "    workspaces        packages/*",
        "    tsCompilerCommand effect-tsgo tsrs",
      ]);
    }),
  );

  it.effect("with every flag, changes every setting", () =>
    Effect.gen(function* () {
      const { repo } = yield* stub();
      const { draft, settings } = yield* draftWith({ [SETTINGS_FILE]: handWritten("@acme") });
      const flags = [
        ...["--private-scope", "mine", "--public-scope", "@other"],
        ...["--workspaces", "packages/*", "--workspaces", "apps/*"],
        ...["--ts-compiler-command", " tsgo  --strict "],
      ];
      expect(yield* run(repo, ["config", ...flags], { draft })).toBe(0);
      expect(yield* settings).toBe(
        handWritten("@other")
          .replace("@repo", "@mine")
          .replace('["packages/*"]', '["packages/*", "apps/*"]')
          .replace('["effect-tsgo", "tsrs"]', '["tsgo", "--strict"]'),
      );
    }),
  );

  it.effect("with no flag, prints every setting and changes nothing, asking nobody", () =>
    Effect.gen(function* () {
      const { repo } = yield* stub();
      const { draft, settings } = yield* draftWith({ [SETTINGS_FILE]: handWritten("@acme") });
      // A question would meet an ended input and interrupt the run (130).
      const machine = { draft, terminal: true, cancelled: true };
      expect(yield* run(repo, ["config"], machine)).toBe(0);
      expect(yield* settings).toBe(handWritten("@acme"));
      expect(yield* stdoutLines).toEqual([
        "[Unchanged] .rk/settings.json",
        "    privateScope      @repo",
        "    publicScope       @acme",
        "    workspaces        packages/*",
        "    tsCompilerCommand effect-tsgo tsrs",
      ]);
    }),
  );

  it.effect("a malformed scope fails as in init, and writes nothing", () =>
    Effect.gen(function* () {
      const { repo } = yield* stub();
      const { draft, settings } = yield* draftWith({ [SETTINGS_FILE]: handWritten("@acme") });
      const flags = ["--private-scope", "@mine", "--public-scope", "Bad Scope"];
      expect(yield* run(repo, ["config", ...flags], { draft })).toBe(1);
      expect(yield* stderr).toContain("Bad Scope is not a valid scope");
      expect(yield* stdoutLines).toEqual([]);
      expect(yield* settings).toBe(handWritten("@acme"));
    }),
  );

  it.effect("a Workspace pattern init doesn't offer fails, and writes nothing", () =>
    Effect.gen(function* () {
      const { repo } = yield* stub();
      const { draft, settings } = yield* draftWith({ [SETTINGS_FILE]: handWritten("@acme") });
      expect(yield* run(repo, ["config", "--workspaces", "lib/*"], { draft })).toBe(1);
      expect(yield* stderr).toContain("Available: apps/*, packages/*");
      expect(yield* settings).toBe(handWritten("@acme"));
    }),
  );

  it.effect("a compiler command with nothing in it fails, and writes nothing", () =>
    Effect.gen(function* () {
      const { repo } = yield* stub();
      const { draft, settings } = yield* draftWith({ [SETTINGS_FILE]: handWritten("@acme") });
      expect(yield* run(repo, ["config", "--ts-compiler-command", " "], { draft })).toBe(1);
      expect(yield* stderr).toContain("such as effect-tsgo tsrs");
      expect(yield* settings).toBe(handWritten("@acme"));
    }),
  );

  it.effect("sets a setting that is missing in the file", () =>
    Effect.gen(function* () {
      const { repo } = yield* stub();
      const { draft, settings } = yield* draftWith({
        [SETTINGS_FILE]:
          '{ "privateScope": "@repo", "workspaces": ["libs/*"], "tsCompilerCommand": ["tsgo"] }',
      });
      expect(yield* run(repo, ["config", "--public-scope", "@acme"], { draft })).toBe(0);
      expect(JSON.parse(yield* settings)).toEqual({
        privateScope: "@repo",
        publicScope: "@acme",
        workspaces: ["libs/*"],
        tsCompilerCommand: ["tsgo"],
      });
    }),
  );

  it.effect("fails naming a setting malformed in the file, even given its flag", () =>
    Effect.gen(function* () {
      const { repo } = yield* stub();
      const contents = '{ "privateScope": "@repo", "publicScope": 3 }';
      const { draft, settings } = yield* draftWith({ [SETTINGS_FILE]: contents });
      expect(yield* run(repo, ["config", "--public-scope", "@acme"], { draft })).toBe(1);
      expect(yield* stderr).toContain('["publicScope"]');
      expect(yield* settings).toBe(contents);
    }),
  );

  it.effect("fails naming a setting the flags leave missing, and writes nothing", () =>
    Effect.gen(function* () {
      const { repo } = yield* stub();
      const contents = '{ "privateScope": "@repo" }';
      const { draft, settings } = yield* draftWith({ [SETTINGS_FILE]: contents });
      expect(yield* run(repo, ["config", "--private-scope", "@mine"], { draft })).toBe(1);
      expect(yield* stderr).toContain('["publicScope"]');
      expect(yield* settings).toBe(contents);
    }),
  );

  it.effect("in a Repo that isn't set up, writes nothing", () =>
    Effect.gen(function* () {
      const { repo } = yield* stub();
      const { draft } = yield* draftWith({});
      const flags = ["--private-scope", "@repo", "--public-scope", "@acme"];
      const machine = { draft, terminal: true, cancelled: true };
      expect(yield* run(repo, ["config", ...flags], machine)).toBe(1);
      expect(yield* stderr).toContain("Run rk init first");
      expect(yield* draft.exists(SETTINGS_FILE)).toBe(false);
    }),
  );

  it.effect("--dry-run shows what it would write, and writes nothing", () =>
    Effect.gen(function* () {
      const { repo } = yield* stub();
      const { draft, settings } = yield* draftWith({ [SETTINGS_FILE]: handWritten("@acme") });
      const args = ["config", "--public-scope", "@other", "--dry-run"];
      expect(yield* run(repo, args, { draft })).toBe(0);
      expect(yield* stdoutLines).toEqual([
        "[Dry run] nothing written. Would:",
        "  update .rk/settings.json",
        "    privateScope      @repo",
        "    publicScope       @other",
        "    workspaces        packages/*",
        "    tsCompilerCommand effect-tsgo tsrs",
      ]);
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
      const { repo } = yield* stub();
      const { draft } = yield* draftWith({ [SETTINGS_FILE]: handWritten("@acme") });
      expect(yield* run(repo, ["config", ...args, "--json"], { draft })).toBe(0);
      expect(yield* json).toEqual({
        dryRun: false,
        changes,
        runs: [],
        userRuns: [],
        path: SETTINGS_FILE,
        settings: {
          privateScope: "@repo",
          publicScope,
          workspaces: ["packages/*"],
          tsCompilerCommand: ["effect-tsgo", "tsrs"],
        },
      });
    }),
  );
});

describe("a Repo's settings file", () => {
  const commands = [
    ["config"],
    ["pkg"],
    ["pkg", "check"],
    ["pkg", "add", "@repo/widget", "--template", "pkg-effect"],
    ["pkg", "make-public", "@repo/foo"],
    ["pkg", "rm", "@repo/foo", "--auto-confirm"],
    ["dep", "add", "@acme/a", "@acme/b"],
    ["dep", "rm", "@acme/a", "@acme/b", "--auto-confirm"],
    ["jsdoc", "typecheck"],
    ["doctor"],
  ];
  const draftOfFile = (contents?: string) =>
    Effect.provide(
      Draft.Draft,
      TestDraft.layer({ files: contents === undefined ? {} : { [SETTINGS_FILE]: contents } }),
    );

  it.effect.each(commands.map((args) => ({ args })))(
    "missing, fails `$args` naming rk init, and leaves its --help working",
    ({ args }) =>
      Effect.gen(function* () {
        const { repo } = yield* stub();
        const draft = yield* draftOfFile();
        expect(yield* run(repo, args, { draft })).toBe(1);
        expect(yield* stdoutLines).toEqual([]);
        expect(yield* stderr).toContain(
          "ERROR\n  This repo isn't set up: .rk/settings.json doesn't exist. Run rk init first",
        );
        expect(yield* run(repo, [...args, "--help"], { draft })).toBe(0);
        expect((yield* stdoutLines).join("\n")).toContain("USAGE");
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
      names: 'Missing key\n  at ["tsCompilerCommand"]',
    },
    {
      contents:
        '{ "privateScope": "@repo", "publicScope": "@acme", "workspaces": ["lib/*"], "tsCompilerCommand": [] }',
      names: 'at ["tsCompilerCommand"]',
    },
    {
      contents: '{ "privateScope": "@repo", "publicScope": "@acme", "workspaces": [] }',
      names: 'at ["workspaces"]',
    },
    { contents: "{", names: "isn't valid JSON" },
  ])("holding $contents, fails naming the file and the field", ({ contents, names }) =>
    Effect.gen(function* () {
      const { repo } = yield* stub();
      const draft = yield* draftOfFile(contents);
      expect(yield* run(repo, ["pkg", "check"], { draft })).toBe(1);
      const error = (yield* stderr).replaceAll(/\n +/g, "\n  ");
      expect(error).toContain(".rk/settings.json");
      expect(error).toContain(names);
    }),
  );

  it.effect("gives a command the settings in it", () =>
    Effect.gen(function* () {
      const { repo } = yield* stub({
        overrides: {
          check: Effect.gen(function* () {
            const { privateScope, publicScope } = yield* Settings.Current;
            const { report } = yield* Findings.Findings;
            yield* report({ location: "settings", problem: `${privateScope} ${publicScope}` });
            return { packages: 1 };
          }),
        },
      });
      const draft = yield* draftOfFile(
        '{ "privateScope": "@one", "publicScope": "@two", "workspaces": ["lib/*"], "tsCompilerCommand": ["tsc"] }',
      );
      expect(yield* run(repo, ["pkg", "check"], { draft })).toBe(1);
      expect(yield* stderr).toContain("[settings]: @one @two");
    }),
  );

  it.effect("malformed, is never overwritten by init", () =>
    Effect.gen(function* () {
      const { repo } = yield* stub();
      const contents = '{ "privateScope": 3, "publicScope": "@acme" }';
      const draft = yield* draftOfFile(contents);
      expect(yield* run(repo, ["init", "--private-scope", "@repo"], { draft })).toBe(1);
      expect(yield* stderr).toContain('["privateScope"]');
      expect(yield* draft.readFileString(SETTINGS_FILE)).toBe(contents);
    }),
  );
});

describe("pkg rm", () => {
  it.effect("without --auto-confirm and without a terminal, refuses with the command to run", () =>
    Effect.gen(function* () {
      const { commits, repo } = yield* stub();
      expect(yield* run(repo, ["pkg", "rm", "@repo/foo"])).toBe(1);
      expect(yield* stderr).toContain("rk pkg rm @repo/foo --auto-confirm");
      expect(yield* stdoutLines).toEqual([]);
      expect(yield* commits).toEqual([]);
    }),
  );

  it.effect("the same refusal under --json leaves stdout empty, its message on stderr", () =>
    Effect.gen(function* () {
      const { repo } = yield* stub();
      expect(yield* run(repo, ["pkg", "rm", "@repo/foo", "--json"])).toBe(1);
      expect(yield* stdoutLines).toEqual([]);
      expect(yield* stderr).toContain(
        "ERROR\n  no prompt can be answered here, so pass --auto-confirm\n  rk pkg rm @repo/foo --json --auto-confirm",
      );
    }),
  );

  it.effect("--dry-run prints the plan and the tools it would run, and commits nothing", () =>
    Effect.gen(function* () {
      const { commits, repo } = yield* stub();
      expect(yield* run(repo, ["pkg", "rm", "@repo/foo", "--dry-run"])).toBe(0);
      expect(yield* stdoutLines).toEqual([
        "[Dry run] nothing written. Would:",
        "  remove packages/foo",
        "  update tsconfig.json",
        "  run    vp install",
        "  run    vp fmt",
      ]);
      expect(yield* commits).toEqual([]);
    }),
  );

  it.effect(
    "--dry-run --no-install runs no tools, and gives the real run's instruction on stderr",
    () =>
      Effect.gen(function* () {
        const { repo } = yield* stub();
        expect(yield* run(repo, ["pkg", "rm", "@repo/foo", "--dry-run", "--no-install"])).toBe(0);
        expect(yield* stdoutLines).toEqual([
          "[Dry run] nothing written. Would:",
          "  remove packages/foo",
          "  update tsconfig.json",
        ]);
        expect(yield* stderrLines).toEqual([
          "[Next] run vp install to relink the repo's packages, then vp fmt to format what it wrote",
        ]);
      }),
  );

  it.effect("--dry-run --json reports the same plan as a result, with absolute paths", () =>
    Effect.gen(function* () {
      const { repo } = yield* stub();
      expect(yield* run(repo, ["pkg", "rm", "@repo/foo", "--dry-run", "--json"])).toBe(0);
      expect(yield* json).toEqual({
        _tag: "Removed",
        dryRun: true,
        changes: [
          { _tag: "Remove", path: "/repo/packages/foo" },
          { _tag: "Update", path: "/repo/tsconfig.json" },
        ],
        runs: ["vp install", "vp fmt"],
        userRuns: [],
        packageName: "@repo/foo",
        packagePath: "/repo/packages/foo",
        wasPublic: false,
      });
    }),
  );

  it.effect("--auto-confirm commits the changes, installs, and says what it removed", () =>
    Effect.gen(function* () {
      const { commits, repo } = yield* stub();
      expect(yield* run(repo, ["pkg", "rm", "@repo/foo", "--auto-confirm"])).toBe(0);
      expect(yield* commits).toMatchObject([
        { changes: removeChanges, runs: ["vp install", "vp fmt"], userRuns: [] },
      ]);
      expect(yield* stdoutLines).toEqual(["[Removed] @repo/foo at packages/foo"]);
      expect(yield* stderrLines).toEqual([]);
    }),
  );

  it.effect("--no-install commits the changes and says on stderr what is left to do", () =>
    Effect.gen(function* () {
      const { commits, repo } = yield* stub();
      expect(yield* run(repo, ["pkg", "rm", "@repo/foo", "--auto-confirm", "--no-install"])).toBe(
        0,
      );
      expect(yield* commits).toMatchObject([
        { changes: removeChanges, runs: [], userRuns: ["vp install", "vp fmt"] },
      ]);
      expect(yield* stdoutLines).toEqual(["[Removed] @repo/foo at packages/foo"]);
      expect(yield* stderrLines).toEqual([
        "[Next] run vp install to relink the repo's packages, then vp fmt to format what it wrote",
      ]);
    }),
  );

  it.effect("--no-install on a plan that writes nothing advises only the install", () =>
    Effect.gen(function* () {
      const { repo } = yield* stub({
        overrides: {
          planRemove: planning(plannedRemove, removeChanges.slice(0, 1), ["vp install"]),
        },
      });
      expect(yield* run(repo, ["pkg", "rm", "@repo/foo", "--auto-confirm", "--no-install"])).toBe(
        0,
      );
      expect(yield* stderrLines).toEqual(["[Next] run vp install to relink the repo's packages"]);
    }),
  );

  it.effect(
    "--no-install --json prints the Result on stdout and what is left to do on stderr",
    () =>
      Effect.gen(function* () {
        const { repo } = yield* stub();
        expect(
          yield* run(repo, ["pkg", "rm", "@repo/foo", "--auto-confirm", "--no-install", "--json"]),
        ).toBe(0);
        const result = yield* json;
        expect(result).toMatchObject({
          _tag: "Removed",
          runs: [],
          userRuns: ["vp install", "vp fmt"],
        });
        expect(result).not.toHaveProperty("installed");
        expect(yield* stderrLines).toEqual([
          "[Next] run vp install to relink the repo's packages, then vp fmt to format what it wrote",
        ]);
      }),
  );

  it.effect(
    "a public package's removal notes on stderr that npm is untouched, also under --json",
    () =>
      Effect.gen(function* () {
        const { repo } = yield* stub({
          overrides: {
            planRemove: planning({ ...plannedRemove, wasPublic: true }, removeChanges),
          },
        });
        expect(yield* run(repo, ["pkg", "rm", "@repo/foo", "--auto-confirm", "--json"])).toBe(0);
        expect(yield* json).toMatchObject({ _tag: "Removed", wasPublic: true });
        expect(yield* stderrLines).toEqual([
          "[Note] any release already on npm is untouched; deprecate it there if needed",
        ]);
      }),
  );

  it.effect("Ctrl-C at the confirmation (input ends) exits 130 and deletes nothing", () =>
    Effect.gen(function* () {
      const { commits, repo } = yield* stub();
      expect(
        yield* run(repo, ["pkg", "rm", "@repo/foo"], { terminal: true, cancelled: true }),
      ).toBe(130);
      expect(yield* stdoutLines).toEqual([]);
      expect(yield* commits).toEqual([]);
    }),
  );

  it.effect("--no-input never prompts, even at a terminal", () =>
    Effect.gen(function* () {
      const { commits, repo } = yield* stub();
      expect(yield* run(repo, ["pkg", "rm", "@repo/foo", "--no-input"], { terminal: true })).toBe(
        1,
      );
      expect(yield* stderr).toContain("rk pkg rm @repo/foo --no-input --auto-confirm");
      expect(yield* commits).toEqual([]);
    }),
  );

  it.effect("of a package that does not exist, fails listing the packages it could remove", () =>
    Effect.gen(function* () {
      const { commits, repo } = yield* stub({
        overrides: {
          planRemove: () => Effect.fail(unknownPackage("nope")),
        },
      });
      expect(yield* run(repo, ["pkg", "rm", "nope", "--auto-confirm"])).toBe(1);
      expect(yield* stderr).toContain(
        "ERROR\n  no package in packages/* is named nope. Available: @repo/foo (packages/foo)",
      );
      expect(yield* commits).toEqual([]);
    }),
  );

  it.effect("with no package to remove, says where it looked", () =>
    Effect.gen(function* () {
      const { repo } = yield* stub({ overrides: { removablePackages: Effect.succeed([]) } });
      expect(yield* run(repo, ["pkg", "rm"])).toBe(1);
      expect(yield* stderr).toContain("No removable packages in packages/* found");
    }),
  );

  it.effect("without a name or a terminal, refuses listing the packages it could remove", () =>
    Effect.gen(function* () {
      const { repo } = yield* stub();
      expect(yield* run(repo, ["pkg", "rm"])).toBe(1);
      expect(yield* stderr).toContain(
        "so pass <name>. Available: @repo/foo (packages/foo)\n  rk pkg rm <name> --auto-confirm",
      );
    }),
  );
});

describe("pkg add", () => {
  const args = ["pkg", "add", "@repo/widget", "--template", "pkg-effect"];

  it.effect("without --template and without a terminal, refuses listing the templates", () =>
    Effect.gen(function* () {
      const { repo } = yield* stub();
      expect(yield* run(repo, ["pkg", "add", "@repo/widget"])).toBe(1);
      expect(yield* stderr).toContain(
        "so pass --template. Available: pkg-effect\n  rk pkg add @repo/widget --template <template>",
      );
    }),
  );

  it.effect("without --visibility, adds a private package and never asks, even at a terminal", () =>
    Effect.gen(function* () {
      const { commits, repo } = yield* stub();
      // Asking would meet an ended input and exit 130.
      expect(yield* run(repo, [...args, "--json"], { terminal: true, cancelled: true })).toBe(0);
      expect(yield* json).toMatchObject({ visibility: "private" });
      expect((yield* commits).map((commit) => commit.changes)).toEqual([createChanges]);
    }),
  );

  it.effect("an unknown --visibility is a bad command line, under --json too", () =>
    Effect.gen(function* () {
      const { commits, repo } = yield* stub();
      expect(yield* run(repo, [...args, "--visibility", "secret", "--json"])).toBe(1);
      expect(yield* stderr).toContain("--visibility");
      expect(yield* commits).toEqual([]);
    }),
  );

  it.effect("an unknown --visibility shows the help and the error, in text mode", () =>
    Effect.gen(function* () {
      const { repo } = yield* stub();
      expect(yield* run(repo, [...args, "--visibility", "secret"])).toBe(1);
      expect((yield* stdoutLines).join("\n")).toContain("USAGE");
      expect(yield* stderr).toContain("--visibility");
    }),
  );

  it.effect("--json at a terminal still asks: Ctrl-C there exits 130 with stdout empty", () =>
    Effect.gen(function* () {
      const { repo } = yield* stub();
      expect(
        yield* run(repo, ["pkg", "add", "@repo/widget", "--json"], {
          terminal: true,
          cancelled: true,
        }),
      ).toBe(130);
      expect(yield* stdoutLines).toEqual([]);
    }),
  );

  it.effect("--json --no-input at a terminal refuses, naming both flags in the command", () =>
    Effect.gen(function* () {
      const { repo } = yield* stub();
      expect(
        yield* run(repo, ["pkg", "add", "@repo/widget", "--json", "--no-input"], {
          terminal: true,
        }),
      ).toBe(1);
      expect(yield* stderr).toContain(
        "rk pkg add @repo/widget --json --no-input --template <template>",
      );
    }),
  );

  it.effect("reports what it created, as text on stdout", () =>
    Effect.gen(function* () {
      const { commits, repo } = yield* stub();
      expect(yield* run(repo, [...args, "--no-install"])).toBe(0);
      expect((yield* commits).map((commit) => commit.changes)).toEqual([createChanges]);
      expect(yield* stdoutLines).toEqual([
        "[Created] private package @acme/widget at packages/widget from the template -> packages/repokit/templates/pkg-effect",
      ]);
      expect(yield* stderrLines).toEqual([
        "[Next] run vp install to relink the repo's packages, then vp fmt to format what it wrote",
      ]);
    }),
  );

  it.effect("--dry-run --json reports the tools it would run, and no installed", () =>
    Effect.gen(function* () {
      const { repo } = yield* stub();
      expect(yield* run(repo, [...args, "--dry-run", "--json"])).toBe(0);
      expect(yield* json).toEqual({
        dryRun: true,
        changes: [{ _tag: "Create", path: "/repo/packages/widget/package.json" }],
        runs: ["vp install", "vp fmt"],
        userRuns: [],
        packageName: "@acme/widget",
        packagePath: "/repo/packages/widget",
        visibility: "private",
        template: "/repo/packages/repokit/templates/pkg-effect",
      });
    }),
  );

  it.effect("reports what it created, as JSON", () =>
    Effect.gen(function* () {
      const { repo } = yield* stub();
      expect(yield* run(repo, [...args, "--visibility", "private", "--json"])).toBe(0);
      expect(yield* json).toEqual({
        dryRun: false,
        changes: [{ _tag: "Create", path: "/repo/packages/widget/package.json" }],
        runs: ["vp install", "vp fmt"],
        userRuns: [],
        packageName: "@acme/widget",
        packagePath: "/repo/packages/widget",
        visibility: "private",
        template: "/repo/packages/repokit/templates/pkg-effect",
      });
    }),
  );
});

describe("pkg add's folder", () => {
  const args = ["pkg", "add", "@repo/widget", "--template", "pkg-effect"];
  /** A stub Repo whose workspace has `patterns`. */
  const having = (...patterns: ReadonlyArray<string>) =>
    stub({ overrides: { manageablePatterns: Effect.succeed(patterns) } });
  /** The Draft of a Repo that manages `workspaces`. */
  const managing = (...workspaces: ReadonlyArray<string>) =>
    Effect.map(
      draftWith({
        ...FILES,
        [SETTINGS_FILE]: SET_UP[SETTINGS_FILE].replace(
          '["packages/*"]',
          JSON.stringify(workspaces),
        ),
      }),
      ({ draft }) => draft,
    );

  it.effect.each([
    { workspaces: ["lib/*"], folder: "lib" },
    { workspaces: ["./libs/**/"], folder: "libs" },
    { workspaces: ["*"], folder: "." },
    // One folder, whichever pattern reaches it.
    { workspaces: ["lib/*", "lib/**"], folder: "lib" },
    // A package has no one place under these, so the only folder is the other's.
    { workspaces: ["plugins/*/packages/*", "{a,b}/*", "rk-*", "lib/*"], folder: "lib" },
  ])("with $workspaces is $folder, asking nobody", ({ workspaces, folder }) =>
    Effect.gen(function* () {
      const { folders, repo } = yield* having(...workspaces);
      const draft = yield* managing(...workspaces);
      // A question would meet an ended input and exit 130.
      const machine = { draft, terminal: true, cancelled: true };
      expect(yield* run(repo, args, machine)).toBe(0);
      expect(yield* folders).toEqual([folder]);
    }),
  );

  it.effect("with several, is picked at a terminal", () =>
    Effect.gen(function* () {
      const { folders, repo } = yield* having("apps/*", "lib/*");
      const draft = yield* managing("apps/*", "lib/*");
      expect(yield* run(repo, args, { draft, keys: [DOWN, ENTER] })).toBe(0);
      expect(yield* folders).toEqual(["lib"]);
    }),
  );

  it.effect("with several and no terminal, refuses listing them, and takes --folder", () =>
    Effect.gen(function* () {
      const { folders, repo } = yield* having("apps/*", "lib/*");
      const draft = yield* managing("apps/*", "lib/*");
      expect(yield* run(repo, args, { draft })).toBe(1);
      expect(yield* stderr).toContain(
        "so pass --folder. Available: apps, lib\n  rk pkg add @repo/widget --template pkg-effect --folder <folder>",
      );
      expect(yield* run(repo, [...args, "--folder", "./lib/"], { draft })).toBe(0);
      expect(yield* folders).toEqual(["lib"]);
    }),
  );

  it.effect("outside the managed ones is refused, listing them", () =>
    Effect.gen(function* () {
      const { commits, repo } = yield* stub();
      expect(yield* run(repo, [...args, "--folder", "scratchpad"])).toBe(1);
      expect(yield* stderr).toContain("scratchpad");
      expect(yield* stderr).toContain("Available: packages");
      expect(yield* commits).toEqual([]);
    }),
  );

  it.effect("is never one only a pattern the workspace no longer has reaches", () =>
    Effect.gen(function* () {
      const { commits, repo } = yield* stub({
        overrides: { manageablePatterns: Effect.succeed(["lib/*"]) },
      });
      const draft = yield* managing("gone/*", "lib/*");
      expect(yield* run(repo, [...args, "--folder", "gone"], { draft })).toBe(1);
      expect(yield* stderr).toContain("Available: lib");
      expect(yield* commits).toEqual([]);
    }),
  );

  it.effect("with no managed pattern that gives one, fails saying so", () =>
    Effect.gen(function* () {
      const { repo } = yield* having("plugins/*/packages/*");
      const draft = yield* managing("plugins/*/packages/*");
      expect(yield* run(repo, args, { draft })).toBe(1);
      expect(yield* stderr).toContain("No folder for a new package in plugins/*/packages/* found");
    }),
  );
});

describe("pkg add --visibility public", () => {
  const args = [
    "pkg",
    "add",
    "@acme/widget",
    "--template",
    "pkg-effect",
    "--visibility",
    "public",
    "--no-install",
  ];

  it.effect("asks nothing, and leaves checking the name's scope to the planner", () =>
    Effect.gen(function* () {
      const { nameScopes, repo } = yield* stub();
      expect(yield* run(repo, args)).toBe(0);
      expect(yield* nameScopes).toEqual(["@acme"]);
    }),
  );

  it.effect("a malformed scope is named as the problem, before anything is planned", () =>
    Effect.gen(function* () {
      const { nameScopes, repo } = yield* stub();
      const bad = args.map((arg) => (arg === "@acme/widget" ? "@Acme/widget" : arg));
      expect(yield* run(repo, bad)).toBe(1);
      expect(yield* stderr).toContain(
        "@Acme is not a valid scope — use a lowercase name such as @your-org",
      );
      expect(yield* nameScopes).toEqual([]);
    }),
  );
});

describe("pkg make-public", () => {
  const plannedMakePublic: Plan.MakePublic = {
    from: "@repo/foo",
    to: "@acme/foo",
  };
  const planMakePublic = planning(plannedMakePublic, [
    { _tag: "Update", path: "/repo/packages/foo/package.json" },
  ]);

  it.effect("reports the rename, as text on stdout", () =>
    Effect.gen(function* () {
      const { commits, repo } = yield* stub({
        overrides: { planMakePublic },
      });
      expect(yield* run(repo, ["pkg", "make-public", "@repo/foo"])).toBe(0);
      expect(yield* stdoutLines).toEqual(["[Made public] @repo/foo is now @acme/foo"]);
      expect(yield* commits).toMatchObject([{ runs: ["vp install", "vp fmt"], userRuns: [] }]);
    }),
  );

  it.effect(
    "--no-install commits without the install, and says on stderr to install, then format",
    () =>
      Effect.gen(function* () {
        const { commits, repo } = yield* stub({
          overrides: { planMakePublic },
        });
        expect(yield* run(repo, ["pkg", "make-public", "@repo/foo", "--no-install"])).toBe(0);
        expect(yield* commits).toMatchObject([{ runs: [], userRuns: ["vp install", "vp fmt"] }]);
        expect(yield* stderrLines).toEqual([
          "[Next] run vp install to relink the repo's packages, then vp fmt to format what it wrote",
        ]);
      }),
  );

  it.effect("a format that fails after the install fails the command, naming it", () =>
    Effect.gen(function* () {
      const { repo } = yield* stub({
        overrides: {
          planMakePublic: () =>
            Effect.flatMap(Draft.Draft, (draft) =>
              draft.afterCommitAction(
                "vp fmt",
                Effect.fail(new ProcessExited({ command: "vp fmt", exitCode: 1 })),
              ),
            ).pipe(Effect.as(plannedMakePublic)),
        },
      });
      expect(yield* run(repo, ["pkg", "make-public", "@repo/foo"])).toBe(1);
      expect(yield* stderr).toContain("vp fmt exited with 1");
    }),
  );

  it.effect(
    "--dry-run --no-install --json reports the tools it would leave, and no installed",
    () =>
      Effect.gen(function* () {
        const { commits, repo } = yield* stub({
          overrides: { planMakePublic },
        });
        expect(
          yield* run(repo, [
            "pkg",
            "make-public",
            "@repo/foo",
            "--dry-run",
            "--no-install",
            "--json",
          ]),
        ).toBe(0);
        expect(yield* json).toEqual({
          _tag: "MadePublic",
          dryRun: true,
          changes: [{ _tag: "Update", path: "/repo/packages/foo/package.json" }],
          runs: [],
          userRuns: ["vp install", "vp fmt"],
          from: "@repo/foo",
          to: "@acme/foo",
        });
        expect(yield* commits).toEqual([]);
      }),
  );

  it.effect("reports the rename, as JSON", () =>
    Effect.gen(function* () {
      const { repo } = yield* stub({
        overrides: { planMakePublic },
      });
      expect(yield* run(repo, ["pkg", "make-public", "@repo/foo", "--no-install", "--json"])).toBe(
        0,
      );
      expect(yield* json).toEqual({
        _tag: "MadePublic",
        dryRun: false,
        changes: [{ _tag: "Update", path: "/repo/packages/foo/package.json" }],
        runs: [],
        userRuns: ["vp install", "vp fmt"],
        from: "@repo/foo",
        to: "@acme/foo",
      });
    }),
  );

  it.effect("on a package that is already public, succeeds and changes nothing", () =>
    Effect.gen(function* () {
      const { commits, repo } = yield* stub({
        overrides: {
          planMakePublic: () =>
            Effect.fail(new RepoError.RefusedAlreadyPublic({ dir: "/repo/packages/foo" })),
        },
      });
      expect(yield* run(repo, ["pkg", "make-public", "@repo/foo"])).toBe(0);
      expect(yield* stdoutLines).toEqual(["[Already public] packages/foo; nothing to change"]);
      expect(yield* commits).toEqual([]);
    }),
  );

  it.effect("already public, under --json, is its own result", () =>
    Effect.gen(function* () {
      const { repo } = yield* stub({
        overrides: {
          planMakePublic: () =>
            Effect.fail(new RepoError.RefusedAlreadyPublic({ dir: "/repo/packages/foo" })),
        },
      });
      expect(yield* run(repo, ["pkg", "make-public", "@repo/foo", "--json"])).toBe(0);
      expect(yield* json).toEqual({
        _tag: "AlreadyPublic",
        path: "/repo/packages/foo",
      });
    }),
  );

  it.effect("of a package that does not exist, fails listing the private packages", () =>
    Effect.gen(function* () {
      const { repo } = yield* stub({
        overrides: {
          privatePackages: Effect.succeed([listedAt("@repo/bar", "packages/bar")]),
          planMakePublic: () => Effect.fail(unknownPackage("nope")),
        },
      });
      expect(yield* run(repo, ["pkg", "make-public", "nope"])).toBe(1);
      expect(yield* stderr).toContain(
        "ERROR\n  no package in packages/* is named nope. Available: @repo/bar (packages/bar)",
      );
    }),
  );
});

describe("pkg check", () => {
  const manifest = "/repo/packages/foo/package.json";
  const buildConfig = "/repo/packages/foo/tsconfig.build.json";

  /** A Repo whose check holds an update, a new file and the format after them. */
  const fixes = Effect.gen(function* () {
    const draft = yield* Draft.Draft;
    yield* draft.writeFileString(manifest, "{}");
    yield* draft.writeFileString(buildConfig, "{}");
    yield* draft.afterCommitAction("vp fmt", Effect.void);
    return { packages: 1 };
  });
  /** A Repo whose check finds something only a person can settle. */
  const needsDecision = Effect.flatMap(Findings.Findings, (findings) =>
    findings.report({ location: manifest, problem: "needs a decision; do this, or do that" }),
  );

  const draft = TestDraft.layer({ files: { ...SET_UP, [manifest]: "stale" } });

  /** Run `pkg check` with `flags` over the test's Draft. */
  const check = (repo: Stub, ...flags: ReadonlyArray<string>) =>
    Effect.flatMap(Draft.Draft, (draft) => run(repo, ["pkg", "check", ...flags], { draft }));

  it.effect("finding nothing exits 0, silent as text and one Result under --json", () =>
    Effect.gen(function* () {
      const { repo } = yield* stub({ overrides: { check: Effect.succeed({ packages: 1 }) } });
      expect(yield* check(repo)).toBe(0);
      expect(yield* check(repo, "--fix")).toBe(0);
      expect(yield* stdoutLines).toEqual([]);
      expect(yield* check(repo, "--json")).toBe(0);
      expect(yield* json).toEqual({ dryRun: true, changes: [], runs: [], userRuns: [] });
    }).pipe(Effect.provide(draft)),
  );

  it.effect("fails listing every Finding and the command that fixes them, writing nothing", () =>
    Effect.gen(function* () {
      const { repo } = yield* stub({
        overrides: { check: Effect.andThen(needsDecision, fixes) },
      });
      expect(yield* check(repo)).toBe(1);
      expect(yield* stdoutLines).toEqual([]);
      expect(yield* stderr).toContain(
        [
          "ERROR",
          "  [packages/foo/package.json]: out of date",
          "  [packages/foo/tsconfig.build.json]: missing",
          "  [packages/foo/package.json]: needs a decision; do this, or do that",
          "  rk pkg check: 3 problems found, 2 fixable with rk pkg check --fix",
        ].join("\n"),
      );
      expect(yield* (yield* Draft.Draft).readFileString(manifest)).toBe("stale");
    }).pipe(Effect.provide(draft)),
  );

  it.effect("--fix writes what it can, and lists each file on stdout", () =>
    Effect.gen(function* () {
      const { repo } = yield* stub({ overrides: { check: fixes } });
      expect(yield* check(repo, "--fix")).toBe(0);
      expect(yield* stdoutLines).toEqual([
        "[Updated] packages/foo/package.json",
        "[Created] packages/foo/tsconfig.build.json",
      ]);
      expect(yield* (yield* Draft.Draft).readFileString(manifest)).toBe("{}");
    }).pipe(Effect.provide(draft)),
  );

  it.effect("--fix --json reports the files and vp fmt as run", () =>
    Effect.gen(function* () {
      const { repo } = yield* stub({ overrides: { check: fixes } });
      expect(yield* check(repo, "--fix", "--json")).toBe(0);
      expect(yield* json).toEqual({
        dryRun: false,
        changes: [
          { _tag: "Update", path: manifest },
          { _tag: "Create", path: buildConfig },
        ],
        runs: ["vp fmt"],
        userRuns: [],
      });
    }).pipe(Effect.provide(draft)),
  );

  it.effect("--fix fails on what is left, naming what it wrote", () =>
    Effect.gen(function* () {
      const { repo } = yield* stub({
        overrides: { check: Effect.andThen(needsDecision, fixes) },
      });
      expect(yield* check(repo, "--fix")).toBe(1);
      expect(yield* stdoutLines).toEqual([]);
      expect(yield* stderr).toContain(
        [
          "ERROR",
          "  Updated packages/foo/package.json",
          "  Created packages/foo/tsconfig.build.json",
          "  [packages/foo/package.json]: needs a decision; do this, or do that",
          "  rk pkg check: 1 problem found",
        ].join("\n"),
      );
    }).pipe(Effect.provide(draft)),
  );

  it.effect("a file the Draft can't read or write fails naming it", () =>
    Effect.gen(function* () {
      const denied = PlatformError.systemError({
        _tag: "PermissionDenied",
        module: "FileSystem",
        method: "writeFile",
        pathOrDescriptor: manifest,
      });
      const { repo } = yield* stub({ overrides: { check: Effect.fail(denied) } });
      expect(yield* check(repo, "--fix")).toBe(1);
      expect(yield* stderr).toContain("ERROR\n  Failed to write packages/foo/package.json");
    }).pipe(Effect.provide(draft)),
  );

  it.effect.each([
    { args: ["pkg", "sync"], refusal: "sync" },
    { args: ["pkg", "check", "--check"], refusal: "Unrecognized flag: --check" },
    { args: ["pkg", "check", "--dry-run"], refusal: "Unrecognized flag: --dry-run" },
  ])("$args is gone", ({ args, refusal }) =>
    Effect.gen(function* () {
      const { repo } = yield* stub({ overrides: { check: Effect.succeed({ packages: 1 }) } });
      expect(yield* run(repo, args)).toBe(1);
      expect(yield* stderr).toContain(refusal);
    }),
  );
});

describe("dep add", () => {
  it.effect("lists it in dependencies, commits with the install, and says what it added", () =>
    Effect.gen(function* () {
      const { commits, repo } = yield* stub();
      expect(yield* run(repo, ["dep", "add", "@acme/a", "@acme/b"])).toBe(0);
      expect((yield* commits).map((commit) => commit.runs)).toEqual([["vp install", "vp fmt"]]);
      expect(yield* stdoutLines).toEqual(["[Added] @acme/b to dependencies of @acme/a"]);
    }),
  );

  it.effect("--dev and --peer choose the field it lists it in", () =>
    Effect.gen(function* () {
      const { repo } = yield* stub();
      expect(yield* run(repo, ["dep", "add", "@acme/a", "@acme/b", "--dev"])).toBe(0);
      expect(yield* run(repo, ["dep", "add", "@acme/a", "@acme/b", "--peer"])).toBe(0);
      expect(yield* stdoutLines).toEqual([
        "[Added] @acme/b to devDependencies of @acme/a",
        "[Added] @acme/b to peerDependencies of @acme/a",
      ]);
    }),
  );

  it.effect("--dev with --peer is refused, saying which to keep, and changes nothing", () =>
    Effect.gen(function* () {
      const { commits, repo } = yield* stub();
      expect(yield* run(repo, ["dep", "add", "@acme/a", "@acme/b", "--dev", "--peer"])).toBe(1);
      expect(yield* stderr).toContain(
        "--dev and --peer can't be given together; pass only one: --dev for a package only tests and tools use, --peer for one the consumer provides",
      );
      expect(yield* stdoutLines).toEqual([]);
      expect(yield* commits).toEqual([]);
    }),
  );

  it.effect("says where it moved it from", () =>
    Effect.gen(function* () {
      const { repo } = yield* stub({
        overrides: {
          planAddDependency: (input) =>
            Effect.succeed({
              ...plannedAddDependency(input),
              change: Plan.AddChange.cases.Moved.make({
                from: ["devDependencies"],
                to: "dependencies",
              }),
            }),
        },
      });
      expect(yield* run(repo, ["dep", "add", "@acme/a", "@acme/b"])).toBe(0);
      expect(yield* stdoutLines).toEqual([
        "[Moved] @acme/b to dependencies of @acme/a, from devDependencies",
      ]);
    }),
  );

  it.effect("already listed there: succeeds, commits nothing and says so", () =>
    Effect.gen(function* () {
      const { commits, repo } = yield* stub({
        overrides: {
          planAddDependency: (input) =>
            Effect.succeed({
              ...plannedAddDependency(input),
              change: Plan.AddChange.cases.Unchanged.make({}),
            }),
        },
      });
      expect(yield* run(repo, ["dep", "add", "@acme/a", "@acme/b"])).toBe(0);
      expect(yield* commits).toEqual([]);
      expect(yield* stdoutLines).toEqual([
        "[Unchanged] @acme/a already has @acme/b in dependencies",
      ]);
      expect(yield* stderrLines).toEqual([]);
    }),
  );

  it.effect("a private dev dependency of a public package notes where it may be imported", () =>
    Effect.gen(function* () {
      const { repo } = yield* stub({
        overrides: {
          planAddDependency: (input) =>
            Effect.succeed({ ...plannedAddDependency(input), dependencyVisibility: "private" }),
        },
      });
      const note =
        "[Note] @repo/b is private: import it only from tests; public code that imports it fails once installed from npm";
      expect(yield* run(repo, ["dep", "add", "@acme/a", "@repo/b", "--dev"])).toBe(0);
      expect(yield* stderrLines).toEqual([note]);
    }),
  );

  it.effect("--dry-run gives the note too, before the choice is made", () =>
    Effect.gen(function* () {
      const { repo } = yield* stub({
        overrides: {
          planAddDependency: (input) =>
            Effect.succeed({ ...plannedAddDependency(input), dependencyVisibility: "private" }),
        },
      });
      expect(yield* run(repo, ["dep", "add", "@acme/a", "@repo/b", "--dev", "--dry-run"])).toBe(0);
      expect(yield* stderr).toContain("[Note] @repo/b is private");
    }),
  );

  it.effect("--dry-run lists what it would write and run, and commits nothing", () =>
    Effect.gen(function* () {
      const { commits, repo } = yield* stub();
      expect(yield* run(repo, ["dep", "add", "@acme/a", "@acme/b", "--dry-run"])).toBe(0);
      expect(yield* stdoutLines).toEqual([
        "[Dry run] nothing written. Would:",
        "  update packages/a/package.json",
        "  run    vp install",
        "  run    vp fmt",
      ]);
      expect(yield* commits).toEqual([]);
    }),
  );

  it.effect("--json gives the Result", () =>
    Effect.gen(function* () {
      const { repo } = yield* stub();
      expect(yield* run(repo, ["dep", "add", "@acme/a", "@acme/b", "--json"])).toBe(0);
      expect(yield* json).toEqual({
        dryRun: false,
        changes: [{ _tag: "Update", path: "/repo/packages/a/package.json" }],
        runs: ["vp install", "vp fmt"],
        userRuns: [],
        target: { packageName: "@acme/a", packagePath: "/repo/packages/a" },
        targetVisibility: "public",
        dependency: "@acme/b",
        dependencyVisibility: "public",
        field: "dependencies",
        change: { _tag: "Added", field: "dependencies" },
      });
    }),
  );

  it.effect("with nobody to ask, names the arguments to pass, listing the choices", () =>
    Effect.gen(function* () {
      const { repo } = yield* stub();
      expect(yield* run(repo, ["dep", "add"])).toBe(1);
      expect(yield* stderr).toContain(
        "so pass <target>. Available: @acme/a (packages/a), @acme/b (packages/b)\n  rk dep add <target> <dependency>",
      );
    }),
  );

  it.effect("with the target given, names the dependency to pass, listing what it can add", () =>
    Effect.gen(function* () {
      const { repo } = yield* stub();
      expect(yield* run(repo, ["dep", "add", "@acme/a", "--dev"])).toBe(1);
      expect(yield* stderr).toContain(
        "so pass <dependency>. Available: @acme/b (packages/b)\n  rk dep add @acme/a --dev <dependency>",
      );
    }),
  );

  it.effect("a refusal from the planner fails with its message, writing nothing", () =>
    Effect.gen(function* () {
      const { commits, repo } = yield* stub({
        overrides: {
          planAddDependency: () =>
            Effect.fail(new RepoError.SelfDependency({ packageName: "@acme/a" })),
        },
      });
      expect(yield* run(repo, ["dep", "add", "@acme/a", "@acme/a"])).toBe(1);
      expect(yield* stderr).toContain("@acme/a can't depend on itself");
      expect(yield* commits).toEqual([]);
    }),
  );
});

describe("dep rm", () => {
  it.effect("removes it, then says to check for imports left behind", () =>
    Effect.gen(function* () {
      const { commits, repo } = yield* stub();
      const { value, written } = yield* interleaved(
        run(repo, ["dep", "rm", "@acme/a", "@acme/b", "--auto-confirm"]),
      );
      expect(value).toBe(0);
      expect(yield* commits).toHaveLength(1);
      expect(written).toEqual([
        "stdout [Removed] @acme/b from dependencies of @acme/a",
        "stderr [Next] run vpr check: @acme/a may still import @acme/b",
      ]);
    }),
  );

  it.effect("under --no-install, the install and format come before the check", () =>
    Effect.gen(function* () {
      const { repo } = yield* stub();
      expect(
        yield* run(repo, ["dep", "rm", "@acme/a", "@acme/b", "--auto-confirm", "--no-install"]),
      ).toBe(0);
      expect(yield* stderrLines).toEqual([
        "[Next] run vp install to relink the repo's packages, then vp fmt to format what it wrote",
        "[Next] run vpr check: @acme/a may still import @acme/b",
      ]);
    }),
  );

  it.effect("without --auto-confirm and without a terminal, refuses with the command to run", () =>
    Effect.gen(function* () {
      const { commits, repo } = yield* stub();
      expect(yield* run(repo, ["dep", "rm", "@acme/a", "@acme/b"])).toBe(1);
      expect(yield* stderr).toContain("rk dep rm @acme/a @acme/b --auto-confirm");
      expect(yield* stdoutLines).toEqual([]);
      expect(yield* commits).toEqual([]);
    }),
  );

  it.effect("Ctrl-C at the confirmation interrupts, removing nothing", () =>
    Effect.gen(function* () {
      const { commits, repo } = yield* stub();
      expect(
        yield* run(repo, ["dep", "rm", "@acme/a", "@acme/b"], { terminal: true, cancelled: true }),
      ).toBe(130);
      expect(yield* commits).toEqual([]);
    }),
  );

  it.effect("--json gives the Result", () =>
    Effect.gen(function* () {
      const { repo } = yield* stub();
      expect(
        yield* run(repo, ["dep", "rm", "@acme/a", "@acme/b", "--auto-confirm", "--json"]),
      ).toBe(0);
      expect(yield* json).toEqual({
        _tag: "Removed",
        dryRun: false,
        changes: [{ _tag: "Update", path: "/repo/packages/a/package.json" }],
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
      const { commits, repo } = yield* stub();
      expect(yield* run(repo, ["dep", "rm", "@acme/a", "@acme/b", "--dry-run"])).toBe(0);
      expect(yield* stdoutLines).toContain("  update packages/a/package.json");
      expect(yield* stderrLines).toEqual([]);
      expect(yield* commits).toEqual([]);
    }),
  );

  it.effect("not listed: succeeds without asking, commits nothing and says so", () =>
    Effect.gen(function* () {
      const { commits, repo } = yield* stub({
        overrides: {
          planRemoveDependency: (input) =>
            Effect.succeed({
              ...plannedRemoveDependency(input),
              change: Plan.RemoveChange.cases.Unchanged.make({}),
            }),
        },
      });
      expect(yield* run(repo, ["dep", "rm", "@acme/a", "@acme/b"])).toBe(0);
      expect(yield* commits).toEqual([]);
      expect(yield* stdoutLines).toEqual(["[Unchanged] @acme/a doesn't list @acme/b"]);
      expect(yield* stderrLines).toEqual([]);
    }),
  );

  it.effect("with nobody to ask, lists the target's Repo dependencies", () =>
    Effect.gen(function* () {
      const { repo } = yield* stub();
      expect(yield* run(repo, ["dep", "rm", "@acme/a"])).toBe(1);
      expect(yield* stderr).toContain(
        "so pass <dependency>. Available: @acme/b (packages/b)\n  rk dep rm @acme/a <dependency>",
      );
    }),
  );
});

describe("jsdoc typecheck", () => {
  /** A Repo whose examples have `failures`. */
  const failing = (failures: Repo.ExamplesChecked["failures"]) =>
    stub({
      overrides: {
        checkExamples: () =>
          Effect.succeed({
            packages: [{ packageName: "@acme/a", packagePath: "/repo/packages/a", examples: 3 }],
            failures,
          }),
      },
    });
  const renamed = {
    path: "/repo/packages/a/src/Greeter.ts",
    line: 11,
    column: 12,
    code: "TS2305",
    message: "Module '\"@acme/a/Greeter\"' has no exported member 'hello'.",
  };

  it.effect(
    "typechecks with the compiler after --, flags included, and the Repo's without one",
    () =>
      Effect.gen(function* () {
        const compilers: Array<ReadonlyArray<string>> = [];
        const { repo } = yield* stub({
          overrides: {
            checkExamples: ({ compiler }) =>
              Effect.sync(() => compilers.push(compiler)).pipe(
                Effect.as({ packages: [], failures: [] }),
              ),
          },
        });
        expect(
          yield* run(repo, ["jsdoc", "typecheck", "--", "effect-tsgo", "tsrs", "--fast"]),
        ).toBe(0);
        expect(yield* run(repo, ["jsdoc", "typecheck", "--json", "--", "tsgo"])).toBe(0);
        expect(yield* run(repo, ["jsdoc", "typecheck"])).toBe(0);
        expect(compilers).toEqual([
          ["effect-tsgo", "tsrs", "--fast"],
          ["tsgo"],
          ["effect-tsgo", "tsrs"],
        ]);
      }),
  );

  it.effect("a compiler that can't run fails saying how to name the Repo's", () =>
    Effect.gen(function* () {
      const { repo } = yield* stub({
        overrides: {
          checkExamples: ({ compiler }) =>
            Effect.fail(
              new RepoError.CompilerFailed({ compiler: compiler.join(" "), exitCode: 254 }),
            ),
        },
      });
      expect(yield* run(repo, ["jsdoc", "typecheck"])).toBe(1);
      expect(yield* stderr).toContain(
        'effect-tsgo tsrs exited 254 without reporting an error it found: is it installed? Set the Repo\'s tsc-compatible compiler as "tsCompilerCommand" in .rk/settings.json, or pass one to jsdoc typecheck after --',
      );
    }),
  );

  it.effect("says how many examples it checked in each package", () =>
    Effect.gen(function* () {
      const { repo } = yield* stub();
      expect(yield* run(repo, ["jsdoc", "typecheck"])).toBe(0);
      expect(yield* stdoutLines).toEqual([
        "[Checked] 3 examples in @acme/a",
        "[Checked] 1 example in @acme/b",
      ]);
      expect(yield* stderrLines).toEqual([]);
    }),
  );

  it.effect("--json gives the Result, paths absolute", () =>
    Effect.gen(function* () {
      const { repo } = yield* stub();
      expect(yield* run(repo, ["jsdoc", "typecheck", "--json"])).toBe(0);
      expect(yield* json).toEqual({
        checked: 4,
        packages: [
          { packageName: "@acme/a", packagePath: "/repo/packages/a", examples: 3 },
          { packageName: "@acme/b", packagePath: "/repo/packages/b", examples: 1 },
        ],
      });
    }),
  );

  it.effect("fails listing each error at its source line, paths from the root, exit 1", () =>
    Effect.gen(function* () {
      const { repo } = yield* failing([renamed]);
      expect(yield* run(repo, ["jsdoc", "typecheck"])).toBe(1);
      expect(yield* stdoutLines).toEqual([]);
      expect(yield* stderr).toContain(
        "[packages/a/src/Greeter.ts:11:12]: TS2305 Module '\"@acme/a/Greeter\"' has no exported member 'hello'.\n  rk jsdoc typecheck: 1 problem found",
      );
    }),
  );

  it.effect("indents a message's continuation lines under their error", () =>
    Effect.gen(function* () {
      const { repo } = yield* failing([
        { ...renamed, message: "Type 'a' is not assignable.\n  Type 'b' is missing 'c'." },
      ]);
      expect(yield* run(repo, ["jsdoc", "typecheck"])).toBe(1);
      expect(yield* stderr).toContain(
        "TS2305 Type 'a' is not assignable.\n      Type 'b' is missing 'c'.\n  rk jsdoc typecheck:",
      );
    }),
  );

  it.effect("under --json, failures leave stdout empty and go to stderr", () =>
    Effect.gen(function* () {
      const { repo } = yield* failing([renamed]);
      expect(yield* run(repo, ["jsdoc", "typecheck", "--json"])).toBe(1);
      expect(yield* stdoutLines).toEqual([]);
      expect(yield* stderr).toContain("rk jsdoc typecheck: 1 problem found");
    }),
  );

  it.effect("names the command alone in the closing line, whatever compiler it was given", () =>
    Effect.gen(function* () {
      const { repo } = yield* failing([renamed, renamed]);
      expect(yield* run(repo, ["jsdoc", "typecheck", "--", "effect-tsgo", "tsrs"])).toBe(1);
      const errors = yield* stderr;
      expect(errors).toContain("\n  rk jsdoc typecheck: 2 problems found");
      expect(errors).not.toContain("--fix");
    }),
  );

  it.effect("takes no --fix", () =>
    Effect.gen(function* () {
      const { repo } = yield* stub();
      expect(yield* run(repo, ["jsdoc", "typecheck", "--fix"])).toBe(1);
      expect(yield* stderr).toContain("--fix");
    }),
  );

  it.effect("its help says it typechecks the examples in JSDoc comments", () =>
    Effect.gen(function* () {
      const { repo } = yield* stub();
      expect(yield* run(repo, ["jsdoc", "typecheck", "--help"])).toBe(0);
      const help = (yield* stdoutLines).join("\n");
      expect(help).toContain("Typecheck the ts examples in JSDoc comments");
      expect(help).toContain("  rk jsdoc typecheck\n");
    }),
  );
});

describe("doctor", () => {
  const manifest = "/repo/packages/foo/package.json";
  const draft = TestDraft.layer({ files: { ...SET_UP, [manifest]: "stale" } });

  /** A package check that holds a fix, with the format after it. */
  const fixes = Effect.gen(function* () {
    const draft = yield* Draft.Draft;
    yield* draft.writeFileString(manifest, "{}");
    yield* draft.afterCommitAction("vp fmt", Effect.void);
    return { packages: 1 };
  });
  /** A package check that also finds something only a person can settle. */
  const fixesAndReports = Effect.gen(function* () {
    const { report } = yield* Findings.Findings;
    yield* report({ location: manifest, problem: "needs a decision; do this, or do that" });
    return yield* fixes;
  });
  /** An examples check that finds one error. */
  const failingExamples = () =>
    Effect.succeed({
      packages: [{ packageName: "@acme/a", packagePath: "/repo/packages/a", examples: 3 }],
      failures: [
        {
          path: "/repo/packages/a/src/Greeter.ts",
          line: 11,
          column: 12,
          code: "TS2305",
          message: "has no exported member 'hello'.",
        },
      ],
    });

  /** Run `doctor` with `flags` over the test's Draft. */
  const doctor = (repo: Stub, ...flags: ReadonlyArray<string>) =>
    Effect.flatMap(Draft.Draft, (draft) => run(repo, ["doctor", ...flags], { draft }));
  const manifestNow = Effect.flatMap(Draft.Draft, (draft) => draft.readFileString(manifest));

  it.effect("finding nothing exits 0 and says what each check covered, by check", () =>
    Effect.gen(function* () {
      const { repo } = yield* stub({ overrides: { check: Effect.succeed({ packages: 2 }) } });
      expect(yield* doctor(repo)).toBe(0);
      expect(yield* stdoutLines).toEqual([
        "(pkg check)[Checked] 2 packages",
        "(jsdoc typecheck)[Checked] 3 examples in @acme/a",
        "(jsdoc typecheck)[Checked] 1 example in @acme/b",
      ]);
      expect(yield* stderrLines).toEqual([]);
    }).pipe(Effect.provide(draft)),
  );

  it.effect("--json gives one Result covering every check", () =>
    Effect.gen(function* () {
      const { repo } = yield* stub({ overrides: { check: fixes } });
      expect(yield* doctor(repo, "--fix", "--json")).toBe(0);
      expect(yield* json).toEqual({
        dryRun: false,
        changes: [{ _tag: "Update", path: manifest }],
        runs: ["vp fmt"],
        userRuns: [],
        examples: {
          checked: 4,
          packages: [
            { packageName: "@acme/a", packagePath: "/repo/packages/a", examples: 3 },
            { packageName: "@acme/b", packagePath: "/repo/packages/b", examples: 1 },
          ],
        },
      });
    }).pipe(Effect.provide(draft)),
  );

  it.effect("fails once, listing every check's Findings by check, and writes nothing", () =>
    Effect.gen(function* () {
      const { repo } = yield* stub({
        overrides: { check: fixesAndReports, checkExamples: failingExamples },
      });
      expect(yield* doctor(repo)).toBe(1);
      expect(yield* stdoutLines).toEqual([]);
      expect(yield* stderr).toContain(
        [
          "ERROR",
          "  (pkg check)[packages/foo/package.json]: out of date",
          "  (pkg check)[packages/foo/package.json]: needs a decision; do this, or do that",
          "  (jsdoc typecheck)[packages/a/src/Greeter.ts:11:12]: TS2305 has no exported member 'hello'.",
          "  rk doctor: 3 problems found, 1 fixable with rk doctor --fix",
        ].join("\n"),
      );
      expect(yield* manifestNow).toBe("stale");
    }).pipe(Effect.provide(draft)),
  );

  it.effect("--fix fixes what it can, then fails on what needs a decision", () =>
    Effect.gen(function* () {
      const { repo } = yield* stub({
        overrides: { check: fixesAndReports, checkExamples: failingExamples },
      });
      expect(yield* doctor(repo, "--fix")).toBe(1);
      expect(yield* stderr).toContain(
        [
          "ERROR",
          "  Updated packages/foo/package.json",
          "  (pkg check)[packages/foo/package.json]: needs a decision; do this, or do that",
          "  (jsdoc typecheck)[packages/a/src/Greeter.ts:11:12]: TS2305 has no exported member 'hello'.",
          "  rk doctor: 2 problems found",
        ].join("\n"),
      );
      expect(yield* manifestNow).toBe("{}");
    }).pipe(Effect.provide(draft)),
  );

  it.effect("--fix with nothing left to decide lists what it wrote, then what it checked", () =>
    Effect.gen(function* () {
      const { repo } = yield* stub({ overrides: { check: fixes } });
      expect(yield* doctor(repo, "--fix")).toBe(0);
      expect(yield* stdoutLines).toEqual([
        "(pkg check)[Updated] packages/foo/package.json",
        "(pkg check)[Checked] 1 package",
        "(jsdoc typecheck)[Checked] 3 examples in @acme/a",
        "(jsdoc typecheck)[Checked] 1 example in @acme/b",
      ]);
    }).pipe(Effect.provide(draft)),
  );

  it.effect("a check that can't run fails with its error alone, and --fix writes nothing", () =>
    Effect.gen(function* () {
      const { commits, repo } = yield* stub({
        overrides: {
          check: fixesAndReports,
          checkExamples: ({ compiler }) =>
            Effect.fail(
              new RepoError.CompilerFailed({ compiler: compiler.join(" "), exitCode: 254 }),
            ),
        },
      });
      expect(yield* run(repo, ["doctor", "--fix"])).toBe(1);
      const errors = yield* stderr;
      expect(errors).toContain("effect-tsgo tsrs exited 254");
      expect(errors).not.toContain("needs a decision");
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
      const { repo } = yield* stub();
      expect(yield* run(repo, args)).toBe(0);
      expect((yield* stdoutLines).join("\n")).toContain(lists);
    }),
  );

  it.effect.each([{ args: ["pkg"] }, { args: ["init"] }])(
    "outside a Repo, $args fails with NoRepoRoot, as every command does",
    ({ args }) =>
      Effect.gen(function* () {
        // Found before any tool runs, so the real spawner is never used.
        const spawner = Layer.effect(
          ChildProcessSpawner.ChildProcessSpawner,
          ChildProcessSpawner.ChildProcessSpawner,
        ).pipe(Layer.provide(NodeServices.layer));
        const repo = Repo.layer().pipe(Layer.provide(spawner));
        const draft = yield* Effect.provide(Draft.Draft, TestDraft.layer({ files: {} }));
        expect(yield* runIn(repo, args, { cwd: "/elsewhere", draft })).toBe(1);
        expect(yield* stdoutLines).toEqual([]);
        expect(yield* stderr).toContain(
          "ERROR\n  Could not find pnpm-workspace.yaml in /elsewhere or any parent directory",
        );
      }),
  );

  it.effect("repo is no longer a command", () =>
    Effect.gen(function* () {
      const { repo } = yield* stub();
      expect(yield* run(repo, ["repo", "pkg", "check", "--json"])).toBe(1);
      expect(yield* stderr).toContain("repo");
    }),
  );
});

describe("--no-input, read from the raw arguments", () => {
  it.effect.each([
    { flag: "--no-input", asks: false },
    { flag: "--no-input=yes", asks: false },
    { flag: "--no-input=1", asks: false },
    { flag: "--no-input=on", asks: false },
    { flag: "--no-input=y", asks: false },
    { flag: "--no-input=false", asks: true },
  ])("$flag at a terminal: asks is $asks", ({ flag, asks }) =>
    Effect.gen(function* () {
      const { repo } = yield* stub();
      // Asking meets an ended input, so a question interrupts the run (130).
      const code = yield* run(repo, ["pkg", "rm", "@repo/foo", flag], {
        terminal: true,
        cancelled: true,
      });
      expect(code).toBe(asks ? 130 : 1);
    }),
  );
});

describe("colour", () => {
  it.effect("styles a Result's text by meaning on a colour terminal", () =>
    Effect.gen(function* () {
      const { repo } = yield* stub();
      expect(
        yield* run(repo, ["pkg", "rm", "@repo/foo", "--auto-confirm", "--no-install"], {
          colors: true,
        }),
      ).toBe(0);
      // A tag is bold, in the colour of the change it reports: a removal is red.
      expect(yield* stdoutLines).toEqual([
        "[\x1b[1m\x1b[31mRemoved\x1b[39m\x1b[22m] \x1b[36m@repo/foo\x1b[39m at \x1b[36mpackages/foo\x1b[39m",
      ]);
      // What to do next is light blue, apart from the cyan of a name or path.
      expect(yield* stderrLines).toEqual([
        "[\x1b[1m\x1b[38;5;117mNext\x1b[39m\x1b[22m] run \x1b[36mvp install\x1b[39m to relink the repo's packages, then \x1b[36mvp fmt\x1b[39m to format what it wrote",
      ]);
    }),
  );

  it.effect("pkg add --dry-run lists what it creates in the new package as create, in green", () =>
    Effect.gen(function* () {
      const { repo } = yield* stub();
      expect(
        yield* run(repo, ["pkg", "add", "@repo/widget", "--template", "pkg-effect", "--dry-run"], {
          colors: true,
        }),
      ).toBe(0);
      expect(yield* stdoutLines).toContain(
        "  \x1b[32mcreate\x1b[39m \x1b[36mpackages/widget/package.json\x1b[39m",
      );
    }),
  );

  it.effect("styles a dry run's changes by what they do to the Repo", () =>
    Effect.gen(function* () {
      const { repo } = yield* stub({
        overrides: {
          planRemove: planning(plannedRemove, [
            { _tag: "Copy", from: "/repo/templates/t", to: "/repo/packages/widget" },
            { _tag: "Create", path: "/repo/packages/widget/package.json" },
            { _tag: "Update", path: "/repo/tsconfig.json" },
            { _tag: "Remove", path: "/repo/packages/foo" },
          ]),
        },
      });
      expect(yield* run(repo, ["pkg", "rm", "@repo/foo", "--dry-run"], { colors: true })).toBe(0);
      const code = (text: string) => `\x1b[36m${text}\x1b[39m`;
      const green = (text: string) => `\x1b[32m${text}\x1b[39m`;
      const yellow = (text: string) => `\x1b[33m${text}\x1b[39m`;
      const red = (text: string) => `\x1b[31m${text}\x1b[39m`;
      const boldOrange = (text: string) => `\x1b[1m\x1b[38;5;208m${text}\x1b[39m\x1b[22m`;
      expect(yield* stdoutLines).toEqual([
        `[${boldOrange("Dry run")}] nothing written. Would:`,
        `  ${green("copy")}   ${code("templates/t")} -> ${code("packages/widget")}`,
        `  ${green("create")} ${code("packages/widget/package.json")}`,
        `  ${yellow("update")} ${code("tsconfig.json")}`,
        `  ${red("remove")} ${code("packages/foo")}`,
        `  run    ${code("vp install")}`,
        `  run    ${code("vp fmt")}`,
      ]);
    }),
  );

  it.effect("with colour off, puts no escape code in a Result or its advice", () =>
    Effect.gen(function* () {
      const { repo } = yield* stub();
      expect(yield* run(repo, ["pkg", "rm", "@repo/foo", "--auto-confirm", "--no-install"])).toBe(
        0,
      );
      const output = [...(yield* stdoutLines), ...(yield* stderrLines)].join("\n");
      expect(output).toContain("[Removed]");
      expect(output).toContain("[Next]");
      expect(output).not.toContain("\x1b[");
    }),
  );
});

describe("a command line that doesn't parse", () => {
  it.effect.each([{ extra: [] }, { extra: ["--json"] }])(
    "with $extra exits 1, with its help on stdout and its errors on stderr, as Effect does",
    ({ extra }) =>
      Effect.gen(function* () {
        const { repo } = yield* stub();
        expect(yield* run(repo, ["pkg", "rm", "--bogus", ...extra])).toBe(1);
        expect((yield* stdoutLines).join("\n")).toContain("USAGE");
        expect(yield* stderr).toContain("Unrecognized flag: --bogus");
      }),
  );
});

describe("a repo that can't be loaded", () => {
  it.effect("under --json prints its message on stderr, with stdout empty", () =>
    Effect.gen(function* () {
      const failing = Layer.effect(
        Repo.Repo,
        Effect.fail(new RepoError.NoRepoRoot({ marker: Repo.ROOT_MARKER, start: "/nowhere" })),
      );
      expect(yield* runIn(failing, ["pkg", "check", "--json"])).toBe(1);
      expect(yield* stdoutLines).toEqual([]);
      expect(yield* stderr).toContain(
        "ERROR\n  Could not find pnpm-workspace.yaml in /nowhere or any parent directory",
      );
    }),
  );
});

describe("an error from code that knows nothing of CliKit", () => {
  /** A layer that fails with `error`, as a library the repo calls might. */
  const failingWith = <E>(error: E) => Layer.effect(Repo.Repo, Effect.fail(error));

  /** A plain error: no exit code, no `userMessage`. */
  class Offline extends Schema.TaggedError<Offline, { readonly brand: unique symbol }>()(
    "Offline",
    { registry: Schema.String, message: Schema.String },
  ) {}

  it.effect("without userMessage exits 1, left to the runtime to report", () =>
    Effect.gen(function* () {
      const offline = failingWith(
        new Offline({ registry: "npm", message: "the registry is offline" }),
      );
      expect(yield* runIn(offline, ["pkg", "check"])).toBe(1);
      expect(yield* stdoutLines).toEqual([]);
    }),
  );

  /** A library's error with a sentence for users, and internals in its `message`. */
  class QueryFailed extends Schema.TaggedError<QueryFailed, { readonly brand: unique symbol }>()(
    "QueryFailed",
    { message: Schema.String },
  ) {
    override get [CliError.userMessage]() {
      return "the package index could not be read";
    }
  }
  const queryFailed = failingWith(new QueryFailed({ message: "SELECT * FROM packages: locked" }));

  it.effect.each([{ extra: [] }, { extra: ["--json"] }])(
    "with $extra, prints its userMessage on stderr, not its message",
    ({ extra }) =>
      Effect.gen(function* () {
        expect(yield* runIn(queryFailed, ["pkg", "check", ...extra])).toBe(1);
        expect(yield* stdoutLines).toEqual([]);
        const errors = yield* stderr;
        expect(errors).toContain("the package index could not be read");
        expect(errors).not.toContain("SELECT");
      }),
  );
});

describe("paths", () => {
  it.effect("in an error, show relative to the Repo root, and stay absolute outside it", () =>
    Effect.gen(function* () {
      const { repo } = yield* stub({
        overrides: {
          planRemove: () =>
            Effect.fail(
              new RepoError.HasDependents({
                packageName: "@repo/foo",
                dependents: [
                  { path: "/repo/packages/bar/package.json", field: "dependencies" },
                  { path: "/elsewhere/package.json", field: "devDependencies" },
                ],
              }),
            ),
        },
      });
      expect(
        yield* run(repo, ["pkg", "rm", "@repo/foo", "--auto-confirm", "--json"], {
          cwd: "/repo/packages",
        }),
      ).toBe(1);
      expect(yield* stdoutLines).toEqual([]);
      expect(yield* stderr).toContain(
        "  packages/bar/package.json (dependencies)\n  /elsewhere/package.json (devDependencies)",
      );
    }),
  );

  it.effect("in text, render relative to the Repo root, wherever the run started", () =>
    Effect.gen(function* () {
      const { repo } = yield* stub();
      expect(
        yield* run(repo, ["pkg", "rm", "@repo/foo", "--dry-run"], { cwd: "/repo/packages" }),
      ).toBe(0);
      expect(yield* stdoutLines).toEqual([
        "[Dry run] nothing written. Would:",
        "  remove packages/foo",
        "  update tsconfig.json",
        "  run    vp install",
        "  run    vp fmt",
      ]);
    }),
  );

  it.effect("under --json, stay absolute wherever the run started", () =>
    Effect.gen(function* () {
      const { repo } = yield* stub();
      expect(
        yield* run(repo, ["pkg", "rm", "@repo/foo", "--dry-run", "--json"], {
          cwd: "/repo/packages",
        }),
      ).toBe(0);
      expect(yield* json).toMatchObject({
        changes: [
          { _tag: "Remove", path: "/repo/packages/foo" },
          { _tag: "Update", path: "/repo/tsconfig.json" },
        ],
      });
    }),
  );
});

describe("advice", () => {
  const next =
    "stderr [Next] run vp install to relink the repo's packages, then vp fmt to format what it wrote";

  it.effect("pkg add --no-install gives [Next] after the Result", () =>
    Effect.gen(function* () {
      const { repo } = yield* stub();
      const { value, written } = yield* interleaved(
        run(repo, ["pkg", "add", "@repo/widget", "--template", "pkg-effect", "--no-install"]),
      );
      expect(value).toBe(0);
      expect(written).toEqual([
        "stdout [Created] private package @acme/widget at packages/widget from the template -> packages/repokit/templates/pkg-effect",
        next,
      ]);
    }),
  );

  it.effect("pkg rm of a public package gives [Note] after the Result", () =>
    Effect.gen(function* () {
      const { repo } = yield* stub({
        overrides: { planRemove: planning({ ...plannedRemove, wasPublic: true }, removeChanges) },
      });
      const { value, written } = yield* interleaved(
        run(repo, ["pkg", "rm", "@repo/foo", "--auto-confirm"]),
      );
      expect(value).toBe(0);
      expect(written).toEqual([
        "stdout [Removed] @repo/foo at packages/foo",
        "stderr [Note] any release already on npm is untouched; deprecate it there if needed",
      ]);
    }),
  );

  it.effect("under --json, gives [Next] on stderr after the Result on stdout", () =>
    Effect.gen(function* () {
      const { repo } = yield* stub();
      const { written } = yield* interleaved(
        run(repo, ["pkg", "rm", "@repo/foo", "--auto-confirm", "--no-install", "--json"]),
      );
      expect(written).toHaveLength(2);
      expect(written[0]).toMatch(/^stdout \{/);
      expect(written[1]).toBe(next);
    }),
  );

  it.effect("a dry run under --no-install gives [Next] after its lines", () =>
    Effect.gen(function* () {
      const { repo } = yield* stub();
      const { written } = yield* interleaved(
        run(repo, ["pkg", "rm", "@repo/foo", "--dry-run", "--no-install"]),
      );
      expect(written).toEqual([
        "stdout [Dry run] nothing written. Would:",
        "stdout   remove packages/foo",
        "stdout   update tsconfig.json",
        next,
      ]);
    }),
  );
});

describe("--help", () => {
  it.effect.each([
    { args: ["pkg"], example: "rk pkg make-public @repo/widget" },
    {
      args: ["pkg", "add"],
      example: "rk pkg add @acme/widget --template pkg-effect --visibility public",
    },
    { args: ["dep"], example: "rk dep rm @repo/app @repo/core" },
    { args: ["dep", "add"], example: "rk dep add @repo/app @repo/core" },
    { args: ["dep", "rm"], example: "rk dep rm @repo/app @repo/core --auto-confirm" },
    { args: ["pkg", "make-public"], example: "rk pkg make-public @repo/widget" },
    { args: ["init"], example: "rk init --private-scope @repo --public-scope @acme" },
    { args: ["config"], example: "rk config --public-scope @acme" },
    { args: ["pkg", "check"], example: "rk pkg check --fix" },
    { args: ["doctor"], example: "rk doctor --fix" },
    { args: ["pkg", "rm"], example: "rk pkg rm @repo/widget --auto-confirm" },
  ])("`$args --help` shows an example invocation", ({ args, example }) =>
    Effect.gen(function* () {
      const { repo } = yield* stub();
      expect(yield* run(repo, [...args, "--help"])).toBe(0);
      expect((yield* stdoutLines).join("\n")).toContain(example);
    }),
  );

  it.effect("of the root lists its commands, and no examples", () =>
    Effect.gen(function* () {
      const { repo } = yield* stub();
      expect(yield* run(repo, ["--help"])).toBe(0);
      const help = (yield* stdoutLines).join("\n");
      expect(help).toContain("Manage the repo's packages");
      expect(help).not.toContain("EXAMPLES");
    }),
  );

  it.effect("commands that install say how to skip it", () =>
    Effect.gen(function* () {
      const { repo } = yield* stub();
      for (const command of ["add", "make-public", "rm"]) {
        const before = (yield* stdoutLines).length;
        yield* run(repo, ["pkg", command, "--help"]);
        expect((yield* stdoutLines).slice(before).join("\n")).toContain("--no-install");
      }
    }),
  );

  it.effect("lists only the built-in flags this CLI supports", () =>
    Effect.gen(function* () {
      const { repo } = yield* stub();
      yield* run(repo, ["pkg", "rm", "--help"]);
      const help = (yield* stdoutLines).join("\n");
      expect(help).toContain("--help");
      expect(help).toContain("--version");
      expect(help).not.toContain("--wizard");
      expect(help).not.toContain("--log-level");
    }),
  );

  it.effect("stays text under --json", () =>
    Effect.gen(function* () {
      const { repo } = yield* stub();
      expect(yield* run(repo, ["pkg", "rm", "--help", "--json"])).toBe(0);
      expect((yield* stdoutLines).join("\n")).toContain("rk pkg rm @repo/widget --auto-confirm");
    }),
  );
});
