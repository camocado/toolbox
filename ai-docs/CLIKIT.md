# CliKit

How CliKit, the base for this repo's CLIs, applies the general practices in the `typescript-effect` skill's CLI reference, and what it adds on top of Effect. Read that reference first; this page covers only CliKit's own choices. Terms are in [GLOSSARY.md](./GLOSSARY.md).

Designed in issue #12; built by its sub-issues #13–#20. Made a package of its own in #29. Cut down to `effect/cli` plus what Effect can't do in #51 ([ADR-0005](./_adrs/0005-clikit-extends-effect-cli-only-where-effect-cant.md)).

## Where it lives

`packages/clikit`, the Public package `@camocado/clikit`: `Ask`, `Change`, `Check`, `CliKit`, `CliKitError`, `Confirmation`, `Draft`, `DryRun`, `Findings`, `HeldChanges`, `Json`, `Output`, `Spacing`, `Style` and `Subprocess`, with its internals under `src/internal/`, and test support under `src/testing/`. It runs from `src/` in this Repo and ships `dist/` beside `src/` from npm (ADR-0002).

- **Imports** follow Effect: the root re-exports each module as a namespace (`import { CliKit, Style } from "@camocado/clikit"`), and each is also its own path (`@camocado/clikit/Style`). `"sideEffects": false` lets a bundler drop what a CLI doesn't use. `@camocado/clikit/internal/*` is blocked. **Test support** follows `effect/testing`: `@camocado/clikit/testing` re-exports each testing module (`TestDraft`), which the root leaves out.
- **Dependencies**: `effect` is a peer at `~` the catalog's version (`~4.2.1` now), so a CLI and CliKit share one Effect. The range is one minor version, the one the tests run against: `effect/cli` is marked unstable, even its public API, so a later minor may break CliKit before any test of ours ran on it. A catalog bump raises the peer in the same change, once the tests and the release check pass on the new version, and the Release notes it. A wider range needs CI to run the tests at both ends of it. It is not `catalog:`, which pins an exact version and would publish an exact peer. `effect`, `@effect/platform-node` and `@effect/vitest` are devDependencies at `catalog:` for CliKit's own tests.
- **Compatibility**: nothing has been released to npm yet, so nothing outside this Repo depends on the Public packages. Until a first Release goes out, change their APIs freely: no compatibility shims, no deprecations, and no weighing a design by what it would break. A breaking change still takes a `minor` changeset (ADR-0003).
- **Boundary**: CliKit has no Repo dependency, and two rules in `@camocado/oxlint` (`packages/oxlint-plugin`) hold every package to that: a relative import never leaves its package, and a file imports only packages its `package.json` lists, with a published package's `src/` importing a devDependency for its types alone (`no-extraneous-dependencies`, ours until oxlint has its own).

clikit-repo (`packages/clikit-repo`, `@camocado/clikit-repo`) is the Extension for working in a Repo (#95, ADR-0006): primitives a CLI with any conventions can use. It names no folder, scope, setting, flag or command. CliKit and `effect` are its peers, so a CLI has one copy of each, and every edit goes through the Draft.

- **`Repo`**: the root, at `CliKit.Root`, and its packages, each with its manifest and every Workspace pattern that matches it. Which packages there are is listed once; each manifest is read as the run has left it. A command that creates a package passes it along, since the list doesn't grow.
- **`PackageJson`** and **`TsConfig`** read and edit those files, on `Json.edit`. A CLI with fields of its own spreads `PackageJson.fields` into its Struct.
- **`DependencyGraph`** is the packages as Effect's `Graph`, which answers the rest: order, cycles, paths.
- **`Toolchain`** finds the tools a Repo uses among those the CLI lists: `Toolchain.layer({ packageManagers: [VitePlus.pnpm], formatters: [VitePlus.formatter] })`. A package manager is a module exporting one `PackageManager`, its name and the files that mark it included, so another is one new module and one entry in that list. A Repo on one the CLI doesn't list fails with `UnsupportedPackageManager`, naming it. `Pnpm.packageManager` needs only pnpm; `VitePlus.pnpm` runs it through `vp`, listing packages with `vp pm ls`, not `vp ls`: under `vpr` a Repo's own `vp` comes first on the path, and it lacks the short form.
- **`Template`** reads a folder the CLI gives and holds a copy of it, each file's text changed by the CLI's function.
- **Filesystem failures** are Effect's `PlatformError`, which has no `userMessage`: a CLI names them its own way, as repokit's `RepoError.draftFailed` does.

repokit (`packages/repokit`, `@camocado/repokit`) is the CLI built on both, and where this Repo's conventions live: the `rk` bin, the handlers of `init`, `config`, `pkg`, `dep`, `jsdoc check`, which typechecks the examples in JSDoc comments, `ai-doc check`, which checks the AI docs, `ai-doc area add` and `ai-doc area rm`, which add and delete an area of work, `ai-doc clean`, which clears their inbox, outbox and temp folders, and `doctor`, which runs every check, the templates its commands copy, in `templates/<group>/` for the group that copies them (`templates/pkg/pkg-effect`), and, under `src/internal/repo/`, the planners, settings, scopes, publish fields, fragments and errors. It exports only `rk`. The root lists it as a devDependency, so pnpm links `rk` and the `rk` task runs it as an install would. It is a CLI (#158): `rk` is the committed stub `bin/rk.mjs`, which runs the bundle `vpr build` writes to `dist/bin.mjs`, here as from npm, and exits naming `vpr build` when there is none. The bundle holds every dependency, so its manifest lists them as devDependencies, and it finds its templates through its own `package.json`, by name, not a path relative to the running file. The release check (`packages/release-check`) installs its tarball alone and runs it.

repokit reads a Repo's settings from `.rk/settings.json` at its root, committed, one file for everyone (#120): `privateScope` (the **private scope**), `publicScope` (the **public scope**), `tsCompiler` (`tsc` or `tsrs`), `effectTsGo` (whether checks run the compiler through effect-tsgo, so `jsdoc check` runs `effect-tsgo tsrs` or `tsrs`, unless given another after `--`), all required. Where the managed packages and the AI docs are is a convention, not a setting (#147): a setting only serves a layout other than this Repo's, which nothing here has. Nothing falls back to `tsc`. The lint plugin reads none of them.

- **`rk init`** is the only command that creates the file. It asks for each setting but the compiler's, with a flag for each, starting at the current answer, or, before there is one, at the scope most packages already use. Without a terminal the current answer stays, and a setting with none fails naming its flag: a scope in use is only suggested, never taken unconfirmed, and packages that can't be listed only cost the suggestion.
- **The compiler settings** (#145) are never asked, and `init` takes no flag for them. When one is missing, `init` finds it in the root `package.json`'s dependencies and devDependencies (`ts-compiler.ts`), before any question: `tsCompiler` is `tsrs` when it is listed, even beside `typescript`, else `tsc` when `typescript` is, and `init` fails with `NoCompilerListed` when neither is; `effectTsGo` is whether `@effect/tsgo` is listed. The manifest, not `node_modules`, so it works before an install and isn't fooled by a compiler a dependency brings. One already set is kept. `rk config` changes them with `--ts-compiler <tsc|tsrs>` and `--effect-tsgo` / `--no-effect-tsgo`.
- **A missing tool** is one the compiler settings run whose bin isn't in the root's `node_modules/.bin`: `tsc` or `tsrs`, and `effect-tsgo` when `effectTsGo` is true. `jsdoc check` reports each as a Finding on the settings file, naming the setting and how to fix it, and checks no examples, so `doctor` goes on with its other checks. A compiler given after `--` isn't looked for.
- **A public CLI** (#158), a package with a `bin` and only `./package.json` in its `exports` (`Packages.kindOf`), builds with tsdown, and `pkg check` holds it to rules of its own (`cliRules` in `plan.ts`, the fields in `cli-build.ts`), each a Finding `--fix` fixes: `bin` runs a stub in `bin/<name>.mjs`, `exports` hold `./package.json` alone, `dependencies` move to devDependencies, the `build` script is `tsdown`, `files` hold the stubs, `dist/bin.mjs`, its map and `src/`, and `publishConfig` swaps nothing. Each stub is kept as `templates/build/` has it. It has no build config, which is a Finding for a person, and may depend on a private package, since it bundles it. The shared config bundles from `src/bin.ts`, and fails the build on anything bundled that its devDependencies don't bring, or anything the bundle would import but Node's own modules.
- **A public Library** (#160), any other public package under `packages/`, ships what it runs here too (ADR-0007): `pkg check` (`libraryRules` in `plan.ts`, the fields in `publish-fields.ts`) leads its `exports` from `src/*.ts` to `dist/*.js`, drops every `publishConfig` swap (`exports`, `imports`, `bin`), and keeps its build config emitting declarations only (`BuildConfig.withDeclarationsOnly`), each a Finding `--fix` fixes. Its tests still reach its own modules as `#src/*`, and other packages, its own tests included, run its build.
- **Every public package's `tsdown.config.ts`** builds it as its kind, `build("cli")` or `build("library")`, and the root's `tsdown.shared.ts`, which a Repo with any public package has, holds both builds. `pkg check` keeps each as `templates/build/` has them, the package config's import of the shared one repointed for its depth and its kind written in (`tsdown-configs.ts`). A Library is one `.js` and source map in `dist/` for each module in `src/`, with every dependency left external; a private package has no build, and its `exports` stay on `src/`.
- **A public Library's `build` script** (#146, #160) is `tsdown --on-success "<tsCompiler> -b tsconfig.build.json"`, one command the task runner caches as one: cached apart, a tsdown rerun would delete declarations the cached compiler never writes back. Its `dev` script is the same in watch mode, and a watch never cleans `dist/`, since tsdown would delete each file before rewriting it while a CLI's watch bundles it: a module deleted under `vpr dev` keeps its build, and stays importable, until the next `vpr build`. Both come from `Fragments.publicManifest(tsCompiler)`: the compiler alone, never effect-tsgo, whose checks run in `vpr check`. A CLI's are `tsdown` and `tsdown --watch`. `vpr build` runs every `build` in dependency order, cached, `vpr check` and `vpr test` build first, and `vpr dev` builds, then runs every `dev` at once. `pkg check` holds every public package to its scripts, so after `rk config --ts-compiler` the next `pkg check --fix` rewrites each script. `pkg add --visibility public` and `pkg make-public` fail with `CompilerNotInstalled` before any question when the compiler's bin isn't in `node_modules/.bin` (`commands/pkg/compiler.ts`), its fix the same as `jsdoc check`'s Finding (`TsCompiler.fix`); a private package's scripts aren't repokit's, so adding one never checks.
- **Each setting's flag** is declared once, in `commands/setting-flags.ts`, and both commands finish with `SettingsOutput.commit`.
- **The managed packages** (#147) are those under `packages/`, at any depth, never a template (`Workspaces.isUnderManaged`). They come from the list pnpm gives, not from a glob of rk's, so a group folder such as `packages/tooling/` needs its own Workspace pattern, `packages/*/*`, for pnpm to list what is in it; adding that pattern is the operator's job. They decide what `pkg rm`, `pkg make-public`, and the target of `dep add` and `dep rm` can be (`Packages.managed`). A package elsewhere, such as in `apps/`, is left alone: `pkg check` and the fixes every planner ends with cover the root and what is under `packages/`, templates included, and nothing else. What only reads the Repo covers every package: `jsdoc check`, `ai-doc check`, a removed package's dependents, and what `dep add` can depend on.
- **`pkg add`'s folder** is the only one under `packages/` a Workspace pattern reaches, or else asked for, with `--folder` (`Workspaces.newPackageFolders`). A pattern gives one only when its wildcards are all at its end, so any name matches: `packages/*` and `packages/tooling/*` do, `packages/*/*` and `{a,b}/*` don't.
- **The AI docs** (#147) are what `AiDocs.PATTERNS` covers: `ai-docs/*`, and `work/*.md`, `work/_adrs/*` and `work/*/_ai-docs/*`, so `ai-doc check` covers every area but not what agents produce in one. Each pattern covers what it matches and everything under it. A Repo with neither `ai-docs/` nor `work/` has none, and its check runs no git.
- **`rk config`** changes the settings given by flag and never asks; with no flag it prints them. A flag can set a setting the file lacks. It fails, writing nothing, when the file holds a malformed setting, even one given by flag, or still lacks one. It returns the same Result as `init` (`commands/settings-output.ts`).
- **Every other command** needs the file, a bare group such as `rk pkg` included, as outside a Repo. `commands/settings.ts`'s `provide`, on each group in `commands/rk.ts`, reads it before the handler runs and provides `Settings.Current`, or fails with `NotSetUp`, naming `rk init`, as `config` does too. A planner that needs a setting has `Settings.Current` in its type, so no setting has an unset case. `--help` is answered before any of this.
- **The file** is read and written through the Draft (`settings-file.ts`), so setup runs no tool. One that doesn't decode fails with `InvalidSettings`, naming the file and the field, for `init` too, which fills in a missing setting but never overwrites a malformed one.
- **Its `$schema`** is `settings.schema.json`, shipped with repokit and named by its path in the root's `node_modules`. It is derived from the Effect Schema, `Settings.File`, and `test/settings-schema.test.ts` fails when the two differ. A pattern reaches it only with the `u` flag.

`CliKitError` holds CliKit's own errors, except `Json.InvalidJson`, which is in `Json`. repokit's own errors live in its `RepoError`; those only a command raises, such as `ConflictingFlags`, live with the commands.

## Starting a CLI

A CLI starts with Effect's own `Command.run`, run by `NodeRuntime.runMain`. CliKit adds a step on the root command and a layer:

```ts
Command.run(cli.pipe(Command.provide(appLayer), CliKit.withRunMode), { version }).pipe(
  Effect.provide(CliKit.layer({ rootMarker: "pnpm-workspace.yaml" })),
  NodeRuntime.runMain,
);
```

- **`CliKit.withRunMode`** goes last on the root command. It adds the run mode's flags, `--json` and `--no-input`, so Effect's parser accepts them and its help lists them. It also provides the root command to every handler as `Ask.CommandTree`: Effect gives a handler only its own input, and a question needs the whole tree to build a command to run. Every question requires `CommandTree` in its type, so a CLI whose commands ask doesn't compile without `withRunMode`.
- **The CLI's own services** go on the root command with Effect's `Command.provide`, once: it reaches every subcommand. A failure building them then happens inside the handler, where Effect prints it like any other. Provided around `Command.run` instead, a failure such as repokit's `NoRepoRoot` would be reported as an unexpected failure.
- **`CliKit.layer`** provides `Ask`, `Style`, Effect's `Formatter` (see [Output](#output)), and Effect's built-in flags limited to `--help`, `--version` and `--completions`. Not `--wizard`, which asks for every flag before the handler runs, a second way to prompt (ADR-0001), and not `--log-level`. It reads the arguments from `Stdio`, as `Command.run` does, to see `--no-input`. It also provides `Root` (see [Paths](#paths)).

## Errors

Errors are Effect's (ADR-0005). An error is a plain `Schema.TaggedError` with a plain-text `message` built from its fields. One meant for people also sets Effect's `[CliError.userMessage]` to that message, and `Command.run` prints it under its `ERROR` heading on stderr, under `--json` too. No error carries styled text, an exit code of CliKit's, or a sentence beyond `message`:

```ts
class AlreadyExists extends Schema.TaggedError<AlreadyExists, { readonly brand: unique symbol }>()(
  "AlreadyExists",
  { dir: Schema.String },
) {
  override get message() {
    return `${this.dir} already exists`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}
```

- **Exit codes are Effect's:** an error's own `Runtime.errorExitCode`, otherwise 1; 130 on interruption, including a quit at a prompt. CliKit adds no exit-code model.
- **An error without `userMessage`**, and a defect, are left to the runtime, which reports them as unexpected failures and exits 1.
- **CliKit's own errors** in `CliKitError` have a type ID that `CliKitError.isCliKitError` checks and a `userMessage` that Effect prints. They exit 1. `MissingInput` holds the parameter as Effect's `InvalidValue` does, by its `param` name and its `kind`, `flag` or `argument`, and spells it `--name` or `<name>` only in its message.
- **A failure is never JSON.** Under `--json` a failure's message goes to stderr; a caller checks the exit code, then reads the right stream. A command line that doesn't parse is the exception Effect makes: its help goes to stdout, its errors to stderr, exit 1.

## Output

- A command returns its Result, and `Output.command` prints it once: under `--json` one JSON value on stdout, the Result itself with no envelope; otherwise the command's `text`, an effect giving the lines for stdout. Failures pass through untouched, for Effect to print.
- `Subprocess.run` streams a tool's output to stderr. `Subprocess.output` returns its stdout on success, and `Subprocess.outputAndExitCode` also gives back a non-zero exit code when the caller needs to read the report. Effect handles spawning and cleanup. `ProcessNotStarted` and `ProcessExited` name the tool, and `ProcessExited` includes its exit code.
- stdout carries only the Result. Advice, such as "run `vp install`", is a function of the Result given to `Output.command` as `advice`, which prints it on stderr after the Result, in both modes, and never after a failure. A handler doesn't print advice itself: printed mid-run, it lands before the Result on a terminal. Commentary that must come before a question, such as why a prompt asks, is not advice: the prompt prints it on stderr as it asks.
- Result text is styled by meaning through the `Style` service: `code`, `label`, `success`, `addition`, `alteration`, `danger`, `caution`, `info`, and `bold`, which makes any text bold. A status tag is lowercase, isn't bold, and takes the meaning of the change it reports, so `[removed]` is the red of a dry run's `remove`. Changes run by risk: `success` and `addition` green, `alteration` yellow, `danger` red; `caution` is orange and `info` light blue, so a warning never looks like a change, nor an instruction like a name. CliKit builds it once from Effect's `TerminalCapabilities.canColor`; with colour off each function returns its input, so no escape code reaches a pipe, a file or JSON. Errors don't use it: their messages are plain text, which Effect's formatter escapes.
- **Suggested commands and help examples start with the CLI's own name**, as Effect's usage line does: `rk pkg check --fix`. How a person runs an installed tool, such as through a package manager, is theirs to know, so CliKit has no setting for it (#116). A message built in an error's `message` getter can't read a service, so a command that suggests one of its own builds it when it raises the error and stores it as one of the error's fields.
- **Help examples** are written by the CLI from the command path (`${commandPath.join(" ")} …`), which Effect can't derive: each shows a real use. A root command whose examples would only repeat its subcommands has none.

## Paths

A CLI shows paths relative to a root it knows, as its toolchain (Vite+, oxlint, Vitest) does, so output reads the same on every machine. A CLI that works on a project from anywhere inside it gives a `rootMarker`; one that doesn't gives none, and its root is where it was run, as a compiler shows paths relative to the directory it ran in.

- **`rootMarker`** names the file that marks the root. Its type suggests `package.json`, `pnpm-workspace.yaml`, `tsconfig.json`, `vite.config.ts` and `.git`, and accepts any string. Without one, the root is where the CLI was run.
- **`CliKit.Root`**, always provided, is the nearest directory at or above the current one holding the `rootMarker`, as a real path; without a marker, or when none holds it, the directory the CLI was run in.
- **Errors**: CliKit's `Formatter`, with `formatError` changed, strips the root from the messages Effect prints. Errors keep absolute paths in their fields, since a message getter can't read a service. A path outside the root stays absolute, and a command an error suggests prints as given: all of `MissingInput`'s message, and the `--fix` command in `CheckFailed`'s.
- **Results**: text is the command's own, and reads `Root` to show paths relative to it; repokit's reads the Repo root, the same directory. JSON keeps every path absolute.
- **repokit** gives `rootMarker: Repo.ROOT_MARKER`, `pnpm-workspace.yaml`. repokit is for monorepos only: `Repo.layer` loads from `Root` and fails with `NoRepoRoot` when it holds no `pnpm-workspace.yaml`, so outside a Repo every command fails, a bare group included.

## Dry runs

Commands that can preview changes declare `dryRun: DryRun.flag` in their config and pipe the command through `DryRun.provide`. The handler and its effects read `DryRun.DryRun` from context. Preview and real runs use the same Result schema. `Confirmation.confirm` returns `true` during a dry run without asking.

`DryRun` has no default, because a missing one would make real changes during what was meant as a preview. Code that reads it, `Confirmation.confirm` included, has `DryRun` in its type, so a command that forgets `DryRun.provide` doesn't compile. A command with no dry run that calls such code provides it as `false` with `Effect.provideService(DryRun.DryRun, false)`.

## The Draft

A command changes files through the `Draft` service (ADR-0006), never by writing them itself. CliKit defines it and its layer over Effect's `FileSystem`, importing no platform package: the program provides the `FileSystem`, as with `KeyValueStore.layerFileSystem` in `effect`. `Draft` has no default, so a program that requires it without providing a layer doesn't compile.

Three modules, split along what the layers share (#90, #113):

- **`Draft`**, the contract: the `Draft` service, its `Service` shape and its Result, `Committed`, with `outputText` and `outputAdvice` to print it; and **`Draft.layerFileSystem`**, the layer on the disk, needing a `FileSystem` and a `Path` (`NodeServices.layer`). Its `Files` are Effect's `FileSystem`, and its `apply` makes the directories a write or copy needs, copies with `overwrite: true` (Effect's copy otherwise skips files already there, where the Draft's reads replace them), and removes recursively.
- **`HeldChanges`**, what every layer shares. A layer supplies only its `Files`: how it reads the files as they are (`readFileString`, `exists`, `readDirectory`, failing as `FileSystem` does) and how it `apply`s one `HeldChange` (`Write`, `Copy` or `Remove`). `HeldChanges.make(files)` builds the rest, the same for every layer: the ordered list of held changes, reads that see them, merged rewrites, the after-commit actions and `commit`. `Draft` imports it to build `layerFileSystem`, so it imports `Draft` for types alone.
- **`TestDraft`**, test support: `TestDraft.layer({ files })`, the in-memory layer.

What every layer does, because `HeldChanges` does it:

- **Reads** (`readFileString`, `exists`, `readDirectory`) see the run's earlier changes, layered over the files as they are, one held change at a time. They fail with Effect's `PlatformError`, as `FileSystem` does. A directory stays when what it held is removed, as on a disk, the in-memory layer included.
- **Changes** (`writeFileString`, `copy`, `remove`) are held, in order. Each reads the files to decide what to hold, so each fails as a read does. A write is reported as `Update` when the file was there before the command and `Create` otherwise, inside a copy too. A second write to a file nothing has touched since takes the first's place, so it is one change; one that puts the file back as it was drops it, so the Result never lists a file those writes left alone. A copy onto a directory merges into it, its files replacing those of the same name.
- **After-commit actions**: `afterCommitAction(label, effect)` queues one, taking its requirements from where it is queued. With `{ leaveToUser: true }`, such as for an install `--no-install` turned off, it doesn't run, and the Result names it for the user to run.
- **`commit`** applies the changes in order through the layer's `apply`, then runs the actions in order, and empties the Draft. When a change fails, it removes the directories its copies made, the highest missing one above each copy target included, and runs no action. It requires `DryRun`: under a dry run it applies and runs nothing, and reports the same. A command that needs no action when nothing changed queues none. A removal of what isn't there, and a write that leaves a file as it is, hold nothing. A symlink is removed itself, never what it leads to, and one that leads nowhere is still there to remove, though `exists` says it isn't.
- **Its Result** is `Draft.Committed`, `{ dryRun, changes, runs, userRuns }`, each change a `Change.Change` (its own module, since other Results report changes too), the shape repokit's commands report. Pass `Draft.outputText` and `Draft.outputAdvice` to `Output.command`: a dry run lists what it would `copy`, `create`, `update` and `remove` and each action it would `run`; a real run prints `[created]`, `[updated]` and `[removed]` lines, paths relative to `CliKit.Root`; and the actions left for the user are one `[next] run …` line on stderr, under a dry run too.

`test/Draft.test.ts` covers this over the in-memory layer, and `test/DraftFileSystem.test.ts` the disk layer over a real temporary folder. A file-changing CLI needs CliKit alone; the release check runs a script on it from `node_modules` to prove that.

## Editing JSON

`Json.edit(path, f)` edits a JSON file through the Draft, with or without comments: it parses the file as the run has left it with Effect's `Jsonc`, and replaces only the text of what `f` changed (`internal/json-text.ts`). Comments, layout and the place of every other key stay, number-like keys included (#104). A changed value takes the file's indent and line endings. An array that changes, or an object whose keys change order, is written whole, so comments inside it go; a removed key takes the comment beside it. A trailing comma is read and kept, since a tsconfig may have one. Each edit is read back before it is held, and one that doesn't give the value asked for is written whole instead. An edit that leaves the value as it was holds nothing. `Json.read(path)` gives the value alone. A file that isn't JSON fails with `Json.InvalidJson`, naming it.

## Checks

A command that checks changes nothing and fails listing what it found; `--fix` has it fix what it can (#91). The handler is the same for both and never reads the flag:

```ts
Command.make("check", { fix: Check.flag }, () =>
  Effect.gen(function* () {
    // --fix can do it
    yield* findings.fix('exports "./*" opens every internal module', blockInternals);
    // a person has to
    yield* findings.report({
      location,
      problem: "private package has publishConfig",
      fix: Findings.manual("delete it, or make the package public"),
    });
    return yield* draft.commit;
  }).pipe(Check.failOnFindings, Output.command({ result: Draft.Committed, text: Draft.outputText })),
).pipe(Check.provide);
```

- **`Check.provide`** provides `DryRun`: a check is a dry run unless given `--fix`. A checking command takes no `--dry-run`, since its Findings name each file `--fix` would write.
- **A Finding** is `{ location, problem, fix }` (#133). `problem` says only what is wrong; what to do about it is the fix's to say. `location` is what a person reads in brackets, and a path in it is absolute. `fix` is `Automatic`, with the lines saying what `--fix` changes; `Manual`, with advice (`Findings.manual`); or `Unknown` (`Findings.unknown`), for a problem nobody can say how to fix, such as another tool's error.
- **`findings.fix(problem, fix)`** runs a rule's fix against the Draft and gives a Finding for each file that changes, so the fix is the check and no separate condition can disagree with it. The location is the file. A file it edits with `Json.edit`, or a wrapper such as `PackageJson.edit`, lists its differences, such as `exports["./internal/*"] is missing; it should be null`, each rule's from its own edits (`internal/json-edits.ts`); any other says `--fix creates it`, `--fix removes it` or `--fix rewrites it`.
- **`findings.report(finding)`** gives one `--fix` can't fix. Only `findings.fix` gives an automatic one, so passing one to `report` doesn't compile.
- **Two mistakes in a rule are defects naming the file**, caught before anything is written: changing a file outside a fix, and a file a fix changed that ends up as it was, because another rule put it back. `HeldChanges` tells `internal/draft-watch.ts` of each change as it is held, so a fix is followed even when it uses a `draft` read before it.
- **`Check.failOnFindings`** provides `Findings` to the handler, so one that reports without it doesn't compile, and fails with `CliKitError.CheckFailed` when anything was found. When `--fix` changed files first, they are listed on stderr ahead of the error, as `[updated]` lines, so nothing that worked reads as part of the failure. Its message lists `[location]: problem` per Finding, fixable ones first, its fix indented under it, then a closing line: `rk pkg check: 3 problems found, 2 fixable with rk pkg check --fix`. Finding something fixable in a command without `Check.flag` is a defect.
- **A command that runs several checks**, such as repokit's `doctor` (#106), pipes each through `Check.named("pkg")`, so its Findings, fixed or reported, say which check they came from: `(pkg) [location]: problem`. `doctor` labels its text the same way with `Check.labelled`, `(pkg) [pass] All 5 packages …`; both pad the labels, so what follows lines up. There is a line for every check, so a healthy run shows each one ran. The checks share one Draft, committed after the last, so one that can't run fails with its own error and leaves nothing written. A new check in repokit is its own command, the `check` of its group, and is added to `doctor`, which labels it with the group's own name.
- **A check that changes no files**, such as repokit's `jsdoc check`, returns a Result of its own without `dryRun` and `changes`, takes neither `Check.flag` nor `Check.provide`, and fails only on what it reported.
- **repokit's `ai-doc check`** (#135) is another. Its rules are in `internal/repo/ai-docs.ts`: a link or an image leads to a file or folder in the Repo, a `[[skill-name]]` is a skill in `.agents/skills` or `.claude/skills`, and a `ROUTER.md` links to each Markdown file and folder beside it. Which files there are is git's to say (`git-files.ts`), so one it ignores is never scanned; with no AI docs, git isn't run. It reads Markdown with Effect's `MarkdownParser`, which gives no line for a link, so a Finding quotes the link as written, to search for. That parser takes inline links only, `[text](path)`, the form AI docs use: a reference link, `[text][ref]`, is text to it, and isn't checked.
- **Each of repokit's checks that finds nothing says what holds**, as one or more `[pass]` lines (`commands/passed.ts`), after what `--fix` changed; `doctor` prints the same lines, labelled. `Draft.outputText` alone has no lines for an empty Result. Under `--json` a check prints only the Result.
- **repokit's `pkg check`** is the first: `Plan.check` runs its rules over every package (see [repokit's planners](#repokits-planners)).

## repokit's planners

Every repokit command that changes files plans and commits through the Draft (#91, #93). A handler never reads the dry run, and never runs a tool itself:

```ts
const plan = yield* repo.planRemove({ name, install: options.install }); // holds, queues the tools
// confirm, or stop: nothing is written yet
const outcome = yield* draft.commit;
```

- **`Plan`'s planners** hold their changes in the Draft and return only what they decided, such as the new package's name. Each refuses before it holds anything.
- **`runRules`** is the rules of `pkg check`, each a `findings.fix` or a `findings.report`, in an order that matters. Publish fields are derived from `exports`, so internals are blocked first. They can also add the `exports` that call for source imports, so those come after. A planner that changes a package ends with the same rules through `sync`, which applies the fixes and drops the Findings.
- **`Members`** is what they read: clikit-repo's packages, each told apart as the root, a template or a package, with its build config. Every file is read through the Draft, so a step sees what the steps before it changed, committed or not. A package this run created isn't listed; `Members.at` reads it where a planner needs it. `Members.sources` is the files a rename reads.
- **`Repo`** runs a planner and queues the tools after it, in one place (`withTools`): `vp install` when the plan relinks, then `vp fmt` over each file it wrote. Under `--no-install` both are left to the user, since the format loads config only the install links.
- **The Result** is `Draft.Committed` plus the command's own fields. A dry run prints `Draft.outputText`; a real run prints the command's one line (`PlanOutput.planText`), and its advice says why to run each tool.
- **`RepoError.draftFailed`** goes on every handler that commits: it names a file the Draft couldn't read or write as `RepoError.FileSystemFailed`, so Effect prints it.

## Adding an area

repokit's `ai-doc area add <name> --purpose <purpose>` (#137) creates `work/<name>/` with its AI docs, inbox, outbox and temp folder.

- **It asks for the name and the purpose** when they are left out. The name is lowercase and hyphenated. `Repo.newArea` refuses a malformed or taken one before the purpose is asked.
- **Its files are code**, `internal/repo/area-files.ts`: `area(name)` for the area's, and `work` for `work/`'s own router and glossary. Unlike `pkg-effect`, no tool checks a few lines of Markdown where they sit, so a function, with its name typed, beats a folder of templates. They are written one by one, so a dry run lists each.
- **What is already there only gains lines** (`internal/repo/areas.ts`): the area's line goes last under `## Areas` in `work/ROUTER.md`, a heading added when it is missing, or replaces the one a deleted area of that name left; and `.gitignore` gains the lines it lacks for the folders `ai-doc clean` clears. The settings don't change: the AI docs' convention already covers every area. `work/GLOSSARY.md` comes only with a new `work/ROUTER.md`, which links to it.
- **It runs no tool**: a format could change lines of a router that were already there.
- **Its tests run on a real temporary folder** (`repoOnRealDisk`, in `commands.test.ts`).

## Removing an area

`ai-doc area rm <name>` deletes `work/<name>/`, everything in it, and its line in `work/ROUTER.md`. With no name it offers the areas there are: each folder in `work/` with a name an area can have, so not `_adrs/`.

- **What every area shares stays**: the `.gitignore` lines, and `work/`'s own router and glossary, even once the last area goes.
- **It asks with `Ask.ConfirmTyped`**, as `ai-doc clean` does: git ignores what is in the inbox and temp folder, so nothing brings it back. `--auto-confirm` skips the question. It plans before asking, so a yes is never followed by a refusal.
- **The folder is one removal in the Draft**, so the dry run and the Result name it once, not each file.

## Clearing the AI docs' folders

repokit's `ai-doc clean` (#138) deletes what is in the `_inbox/` (`--inbox`), `_outbox/` (`--outbox`) and `_tmp/` (`--tmp`) folders, or all three (`--all`), of `ai-docs/` and of each area, `work/<area>/`.

- **Everything goes but the folder and its own `.gitkeep`**, subfolders and any `.gitkeep` in them included. `--all --no-tmp` leaves one folder out. With no folder chosen it fails with `NoFolderChosen`, and with nothing to delete it asks nothing and exits 0.
- **It asks with `Ask.ConfirmTyped`**, since git may not be able to bring the files back (it isn't asked which it tracks), and its `intro` lists every file on stderr first. `--auto-confirm` alone skips the question; `--dry-run` gives the list as its Result.
- **What goes is read from the disk** (`internal/repo/clean.ts`), not through the Draft, which can't tell a symlink from what it leads to. A symlink is deleted, never followed, and a folder or an area that is itself a symlink is left alone.
- **The Draft holds one removal for each thing directly in a folder**, since each read of the Draft goes through every change it holds, and a temp folder can hold thousands of files. So the Result's `changes` name a subfolder once, and its `files` and `emptyFolders` name everything in it. The text prints those.
- **It reads the folders again before it commits**, and fails with `FoldersChanged`, deleting nothing, when they no longer hold what it listed: a subfolder goes whole, so a file an agent added to it while the question waited would go without being listed.
- **Its tests run on a real temporary folder** (`repoOnRealDisk`, in `commands.test.ts`): the in-memory Draft has no symlinks.

## Prompting

One mechanism: [ADR-0001](./_adrs/0001-one-prompting-mechanism.md).

- Commands ask through the `Ask` module. Each question runs one of Effect's prompts, is named for it, and takes its options: `Ask.String` (`Prompt.String`), `Ask.Select` (`Prompt.Select`), `Ask.MultiSelect` (`Prompt.MultiSelect`), `Ask.Toggle` (`Prompt.Toggle`) and `Ask.Confirm` (`Prompt.Confirm`), with `Ask.Prompt({ prompt, param })` for any other prompt. Each but `Ask.Prompt` adds `param`, the parameter that answers it, and `provided`, what that parameter parsed: a value given is returned without asking, and a confirmation returns `true` without asking when `provided` is `true` (a flag such as `--auto-confirm`). `Ask.Toggle` is Effect's on-or-off switch for any setting, such as whether to watch: its flag is optional (`Flag.optional`), so `--watch` or `--no-watch` given is told apart from neither, which asks.
  - **A confirmation's strictness is the command's choice.** `Ask.Confirm` is the convenient one, on Effect's `Prompt.Confirm`: one key answers, `y` or `t` confirming, `n`, `f` or Enter alone answering no. `Ask.ConfirmToggle`, on `Prompt.Toggle` labelled `yes` and `no`, starts at no and is moved with the arrow keys or tab then submitted with Enter, so confirming takes two deliberate keys: for a change that is hard to undo. `Ask.ConfirmTyped`, on `Prompt.String` mapped to a boolean, takes only `yes` or `no` typed in full: for one that can't be undone. Its `message` is the question alone; it adds `Type yes to confirm:`, with `yes` styled as `code` so the word to type stands out. All three skip under their flag, and none takes `initial`, so Enter alone never confirms; `Ask.Confirm` takes no `placeholder` either, so its `(y/N)` always says so. Declare `Confirmation.flag` in the command config for `--auto-confirm`, and call `Confirmation.confirm({ question: Ask.Confirm, provided, message })` with the parsed flag value. Choose `Ask.ConfirmToggle` or `Ask.ConfirmTyped` for a stricter question.
  - **Not `Fallback`.** The questions are a fallback for a value not given, but Effect's fallbacks (`withFallbackPrompt`, `withFallbackConfig`, `withDefault`) are its parse-time mechanism, the one ADR-0001 doesn't use, and `CommandSpec` reports them as `fallbacks`. A question also asks things no parameter falls back to, such as a confirmation.
  - **`Ask.MultiSelect`'s `min` and `max`** are Effect's: the prompt won't submit fewer or more. Values given on the command line are held to them too: a person who gives any is answering on the command line, so fewer or more fails with Effect's `InvalidValue` inside the `UserError` Effect prints a handler's failure with, worded as Effect's parser words `Flag.between`. Nothing given is what asks. With a `min` of 1 or more, nobody to answer fails with `MissingInput` listing the choices; without one, nothing picked or nobody to answer gives an empty list.
  - **`param`** is the `Flag` or `Argument` itself, as the command declares it, with its `Ask` mark: declare each asked parameter once as a `const` and use it in both the command's config and its question. A question never spells a parameter: its spelling, `--name` for a flag and `<name>` for an argument, is read from the param through Effect's `CommandSpec`, as the command to run is. Its type is checked: `Ask.String` and `Ask.Select` take a param whose value is an `Option<string>`, `Ask.MultiSelect` one whose value is a `ReadonlyArray<string>`, `Ask.Toggle` an `Option<boolean>` one, `Ask.Confirm`, `Ask.ConfirmToggle` and `Ask.ConfirmTyped` a boolean one, and `Ask.Prompt` any param; each only a marked one. A param with more than one name (built with `orElse`), and one the command being run lacks, are defects naming it, whether or not anyone could answer.
  - `Ask.MultiSelect`'s values come from a repeatable flag (`Flag.atLeast(0)`) or a variadic argument (`Argument.variadic()`), both allowed in one command, in any order on the command line. Declare either with a minimum of 0: a minimum of 1 makes Effect's parser fail before the handler can ask. Whether one is needed is `min`'s to say.
  - A variadic argument goes last. Effect accepts one before another argument, but it takes every positional, so the later argument is always missing (`MissingArgument`).
- Every parameter a question takes is marked, last in its pipe, with when the command asks for it, and a question takes no other: an unmarked one doesn't compile (`Ask.Asked`). `Ask.ifMissing` marks one every run needs, asked whenever it wasn't given, which makes it a **suggested parameter**: the command to run names it whenever it is missing, so one refusal lists everything still needed. `Ask.conditionally` marks one only some runs need, asked as the handler decides (a registry, only when a package is published): the command to run names it only when it is the one asked. Neither mark asks; a question in the handler does. A parameter never asked, such as `--dry-run`, has neither. `Flag.optional` can't carry this: every asked parameter is optional on the command line, or Effect's parser refuses it before the handler can ask.
- **Spacing**: a run's questions form one **question block** on stderr. `ask` prints padding before the first question, or before its intro when it has one, and a gap before each later one. Once a run has asked anything, the block closes after the last answer: padding, the **result separator**, then padding below it. `Output.command` closes it before the Result (a handler that succeeds without `Output.command` leaves it open), and `withRunMode` closes it when the handler fails, before Effect prints the error (whose own formatter starts with a blank line). An interruption leaves it open, and a run that asked nothing prints none of it. Nothing reaches stdout.
  - How much is the CLI's setting, in the `Spacing` module: `questionTopPadding` (1), `questionGap` (0), `questionBottomPadding` (0), `resultSeparator` (`Option.some("---")`; `Option.none()` for none) and `resultSeparatorBottomPadding` (0, and only with a separator). Each padding and gap counts blank lines as Effect's `Schema.Natural`, so anything but 0 or a whole number above it fails building the layer, as a defect. It is a `Context.Reference` with `defaults`, `make` and `layer`, shaped like Effect's own `CliConfig`, and a CLI sets it once by providing `Spacing.layer({ … })` to the program `Command.run` returns. Not Effect's `Config`: that reads from the environment, and this is the author's choice. It is its own module rather than a general settings module because CliKit's other setting, `rootMarker`, is the CLI's own and stays on `CliKit.layer`; a setting with a default that belongs to no existing module is the time to add one, shaped like `CliConfig`.
  - The run's state, where its block is (not begun, open, or closed), is internal (`src/internal/spacing.ts`) and reads `Spacing` as it prints.
- A question is asked only when `TerminalCapabilities.canPrompt` is true and `--no-input` wasn't given. A quit at a prompt (Ctrl-C, or the end of input) interrupts the run, which exits 130.
- A choice built at run time that comes up empty fails with `EmptyChoices`, naming what was looked for, whether or not anyone could answer.
- When nobody can answer, CliKit fails with `MissingInput` and builds the command to run instead from Effect's `CommandSpec`: the command path, the arguments as given, quoted where a shell would split or expand one, then a placeholder for every suggested parameter still missing (`--flag <metavar>`, or `<name>` for a positional argument). A parameter that repeats says so: `<name...>` for a variadic argument, as Effect's usage line writes it, and `--flag <metavar>...` for a repeatable flag, which Effect's help has no mark for. Commands never build usage strings.

## Groups and help

Groups are plain `Command.withSubcommands`, and help is Effect's, unchanged. A group run without a subcommand shows its help on stdout and exits 0, as does `--help`.

## Tests for a CLI

Tests run the CLI in-process the way it starts: `Command.run` with `CliKit.withRunMode` and `CliKit.layer`, the arguments given through `Stdio.layerTest`, the terminal described with a `TerminalCapabilities` layer, and output read from Effect's `TestConsole`, which `@effect/vitest`'s `it.effect` provides. The exit code is the one `Runtime.defaultTeardown` gives for the run's `Exit`. See `packages/clikit/test/CliKit.test.ts` and `packages/repokit/test/commands.test.ts`.

A command runs over the real services behind it, so a test fails when it asks them for the wrong thing: repokit's run over the real `Repo` in memory (`packages/repokit/test/TestRepo.ts`). Replace a method only to force what the files can't, such as what a compiler found.
