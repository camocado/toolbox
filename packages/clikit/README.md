# @camocado/clikit

CliKit is the base a CLI on Effect's `effect/cli` is built on. Effect parses the command line, prints help and runs the handler. CliKit adds what a CLI's commands all need, whatever they do:

- **A run mode for every command.** `--json` prints the Result as one JSON value on stdout. `--no-input` never prompts: a missing answer fails, naming the flag to pass. Agents and CI can then run the CLI as people do.
- **Questions that work with `--no-input`.** `Ask` asks for a flag or argument only when it wasn't given, and only when someone can answer.
- **A Draft of file changes.** A command changes files through the `Draft`, which holds every change until it commits, so `--dry-run` shows the same changes a real run would make. `Json.edit` changes a JSON file and keeps its comments and layout.
- **Checks.** A command that checks changes nothing and fails listing every Finding. `--fix` fixes what it can. A rule gives `Findings` a fix, one thing it found or a list of them, and `Findings.keepFile` holds a file to the text it should have.
- **Output that reads the same anywhere.** Results are styled by meaning, with no colour in a pipe or JSON. Paths are shown relative to the CLI's root. Errors are Effect's, with plain-text messages.

Use it for a CLI on Effect that changes files, or that people and agents both run. A CLI that only parses its flags and prints needs `effect/cli` alone.

## Installing it

`effect` is a peer, so the CLI and CliKit share one Effect. Install it and Node's platform package beside CliKit:

```sh
pnpm add @camocado/clikit effect @effect/platform-node
```

It needs Node 26.14 or later, and runs on the minor version of `effect` its `peerDependencies` names.

## A small CLI

`todo add <task>` adds a task to `todo.json`, creating the file when it's missing. The command returns the Draft's Result, so it supports `--dry-run`, `--json` and `--no-input` with no code of its own for them:

```ts
import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as CliKit from "@camocado/clikit/CliKit";
import * as Draft from "@camocado/clikit/Draft";
import * as DryRun from "@camocado/clikit/DryRun";
import * as Json from "@camocado/clikit/Json";
import * as Output from "@camocado/clikit/Output";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as Argument from "effect/cli/Argument";
import * as Command from "effect/cli/Command";

const add = Command.make(
  "add",
  { task: Argument.String("task"), dryRun: DryRun.flag },
  ({ task }) =>
    Effect.gen(function* () {
      const file = (yield* Path.Path).join(yield* CliKit.Root, "todo.json");
      const draft = yield* Draft.Draft;
      if (!(yield* draft.exists(file))) {
        yield* draft.writeFileString(file, "[]\n");
      }
      yield* Json.edit(file, (tasks) => (Array.isArray(tasks) ? [...tasks, task] : [task]));
      return yield* draft.commit;
    }).pipe(
      Output.command({
        result: Draft.Committed,
        text: Draft.outputText,
        advice: Draft.outputAdvice,
      }),
    ),
).pipe(Command.withDescription("Add a task to todo.json"), DryRun.provide);

// `CliKit.withRunMode` goes last: it adds `--json` and `--no-input` to every command.
const cli = Command.make("todo").pipe(Command.withSubcommands([add]), CliKit.withRunMode);

// The Draft, over the disk, and the platform go in the entry point, so a test can give its own.
Command.run(cli, { version: "0.1.0" }).pipe(
  Effect.provide(
    Layer.mergeAll(CliKit.layer(), Draft.layerFileSystem).pipe(
      Layer.provideMerge(NodeServices.layer),
    ),
  ),
  NodeRuntime.runMain(CliKit.runMainOptions),
);
```

Save it as `todo.ts`, and Node runs it as it is:

```sh
node todo.ts add "Write the README" --dry-run
node todo.ts add "Write the README"
node todo.ts add "Ship it" --json
```

The first prints what it would create and writes nothing. The second prints `[created] todo.json`. The third prints its Result as JSON.

`CliKit.runMainOptions` goes to the platform's `runMain` in every CLI's entry point. With it, a failure nobody named, such as a bug, prints its trace on stderr. Without it, `runMain` prints the trace on stdout, where `--json` puts the Result.

For a whole CLI on CliKit, with many commands, checks and tests, read [repokit's source](https://github.com/camocado/toolbox/tree/main/packages/repokit), the `rk` CLI.

## Modules

Each module is imported by its own path, such as `@camocado/clikit/Draft`, or as a namespace from the root, `import { Draft } from "@camocado/clikit"`. Each has its own documentation in its doc comments.

Three submodules are left out of the root, so a CLI that doesn't import one bundles none of it:

| Import | Holds |
| --- | --- |
| `@camocado/clikit/repo` | Primitives for a CLI that works in a Repo: its packages, one the run has just created included, each with its path from the root, and their `package.json` and `tsconfig.json`, a name's scope, the commands and the entry points a `package.json` gives, which folders a Workspace pattern matches or excludes and where a new package can go, which dependencies stay inside the Repo, the dependency graph with its paths and cycles, its package manager and formatter, its catalogs and what its overrides come to, the dependency fields `vp run` orders a build by, which of its files git keeps, and the files of a folder for the CLI to copy |
| `@camocado/clikit/pack` | `Pack.cli`, the options for bundling a CLI into one file with Vite+, used in its `vite.config.ts`. It needs `vite-plus` |
| `@camocado/clikit/testing` | `TestCli`, which runs a CLI in-process and gives back its exit code and what it showed; `TestFileSystem`, files in memory behind Effect's `FileSystem`; `TestDraft`, a Draft over such files; `TestGit`, which reads their `.gitignore` files as git does; `TestToolchain`, a package manager and a formatter that run nothing and record what they were asked to; and `TestPnpm`, which keeps a Repo made for a test on one pnpm |

## For agents

This package ships a skill for agents, `camocado-clikit`, for the version installed. Link it into your Repo with the skills CLI, from the root:

```sh
npx skills sync -y
```

`vpx` or `pnpm dlx` runs it as well. In a monorepo where only some packages depend on CliKit, add `-r`, so it looks in each package's dependencies too.

The skill is a link into `node_modules`, so it changes with the package when you upgrade, with no new sync. A fresh clone has no links until the sync runs, so to have every clone get them, run it from the `prepare` script of the root `package.json`, in one of two ways.

With `npx`, and nothing more to install:

```json
{
  "scripts": {
    "prepare": "npx skills sync -y --no-frozen-lockfile"
  }
}
```

Or with the skills CLI as a devDependency, `pnpm add -D skills`, so every clone runs the version the lockfile pins:

```json
{
  "scripts": {
    "prepare": "skills sync -y --no-frozen-lockfile"
  }
}
```

In a monorepo where only some packages depend on CliKit, add `-r` to either script too: `skills sync -y -r --no-frozen-lockfile`.

The sync writes `skills-lock.json`, with a hash of each skill: commit it. In CI the sync fails when the lock doesn't match the skills installed, as after an upgrade; `--no-frozen-lockfile` lets it update the lock instead.

## License

MIT
