# Testing

Where a test sits, what it checks, and how its files are named. Adds to the `tdd` skill and the `principle-test-behavior-not-implementation` skill, and overrides them where they disagree. How a test gets its layers is in `references/TESTING.md` of the `typescript-effect` skill.

## Seams

A test drives the code through a seam and checks what can be seen there. Each behaviour is tested at one seam: the one a person or a caller uses.

| Seam | Tests | Example |
| --- | --- | --- |
| A library's public API | Everything the library promises, through its exported modules | `packages/clikit/test/Draft.test.ts` imports `@camocado/clikit/Draft` |
| A CLI's commands, run with `TestCli.run` | What a person sees: output, exit code, the files changed, the questions asked | `packages/repokit/test/commands.test.ts` runs `rk` over a Repo in memory |
| A CLI's entry point, run as a process | How a run ends outside the program `TestCli.run` runs, in Effect's `runMain`: an unexpected failure's trace, and an interruption. And what only a real process meets: a deleted current folder, or an install `rk` can't read | `packages/clikit/test/entryPoint.test.ts`, over `test/utils/toyBin.ts`, and `packages/repokit/test/entryPoint.test.ts`, over the built `rk` |
| A module below the commands, by exception | Logic with many cases that is cheap to reach below the CLI and slow through it, such as a decoder's table of inputs | `packages/repokit/test/Model.test.ts` |
| A lint rule, through oxlint's rule tester | The rule's reports on code written for the test | `packages/oxlint/test/` |
| A test helper, by exception | What the tests built on it rely on and wouldn't notice losing, such as that two Repos in memory share nothing | `packages/repokit/test/testRepo.test.ts` |
| A script, run as a process | What it shows, and that it leaves nothing behind | `packages/repokit/test/rkThrowaway.test.ts` |
| The release check | The Public packages as npm ships them, installed in a throwaway Repo, and the Package skills as `skills sync` links them from the tarballs | `packages/release-check/test/release.test.ts` |

**A behaviour `rk` shows is tested through `rk`.** A test of a module below the commands adds what the CLI can't show cheaply, and never repeats a case a command test already covers.

The tests in a Package skill, such as `packages/clikit/skills/camocado-clikit/examples/todo/test/commands.test.ts`, are examples that ship with it. `vpr test` runs them too, so the examples they drive are held to what they do, and not only to their types.

## What a test checks

The `tdd` skill's rules, with one more: colour is checked in a test about colour, never as escape codes in another.

## Fakes and helpers

Fake only what the code reaches outside itself for: the disk, the terminal, a process, the clock. Use the real code for the rest. Effect's own fakes are in the `typescript-effect` skill's `references/TESTING.md`.

| Need | Use |
| --- | --- |
| Files, through the Draft | `TestDraft.layer({ files })`, from `@camocado/clikit/testing` |
| Files read directly, with Effect's `FileSystem` | `TestFileSystem.layer({ files })`, from the same, with `Layer.fresh(Draft.layerFileSystem)` on it when the code uses the Draft too, so both see the same files. Not `FileSystem.layerNoop`, whose reads all fail |
| A disk that refuses a read or write | `TestFileSystem.failNext({ path, reason })`, which fails the next use of that path, or with a `method`, its next read or write alone. In `commands.test.ts`, `inMemory` gives it as `failNextOnDisk`. With `namesPath: false`, the error names no path, and with the reason `"BadArgument"`, it is a rejected argument |
| Which files git keeps | `TestGit.layer`, from the same, over `TestFileSystem`: put a `.gitignore` among the files |
| A run of a CLI | `TestCli.run`, from the same |
| A Repo in memory, for repokit | `TestRepo.layer({ files })`, in `packages/repokit/test/utils/testRepo.ts`: see [A Repo in memory](#a-repo-in-memory) |
| What a command asked the package manager, the formatter or a tool to do, or one of them failing | `TestToolchain`, from `@camocado/clikit/testing`, the `PackageManager` and `Formatter` that `TestRepo` runs on: `ran` lists each tool, install and format in order, `timesListed` counts the package listings, `failNext` fails the next of any of the four, and `exec` says what a tool answers. It reads the rest from the files, as pnpm does: the Workspace patterns, catalogs and overrides in `pnpm-workspace.yaml`, and a tool is installed when its bin is in the root's `node_modules/.bin` |
| The compiler `jsdoc check` and `dts check` run, for repokit | `fakeCompiler`, in `commands.test.ts`, given as `exec`: `compiled(files)` is a Repo with it. It isn't a typechecker: it knows one rule, that a number isn't a `string`, and passes everything else. An error it doesn't know is tested on the real toolchain, or with an `exec` that prints it |
| A fake one test file uses | Written in that file, at the bottom |
| A fake or fixture several files use | A helper in `test/utils/` |
| What only a disk or the real tools show: what git tracks, a folder that is no git repository, symlinks, file modes, pnpm and vp | For a CLI, a command test on the real disk, never a test below it: `repoOnRealDisk` in `packages/repokit/test/commands.test.ts`. For a library, a test of its public module in a temporary folder: `packages/clikit/test/repo/Git.test.ts` |

A helper's file is named in camelCase for what it gives, as an internal module is, such as `testRepo.ts` for a Repo in memory, imported as `TestRepo`. CliKit's own `testing` modules are public, so a CLI built on it tests the same way.

## A Repo in memory

`TestRepo.layer({ files })` is the one way to build a Repo in memory in repokit's tests. A test describes the Repo by its files, each `package.json` among them a package, and gets the services `rk` has, `Members` and `Templates` from the part of `rk`'s own layer that stands on the Toolchain (`Services.layerOnToolchain`). Only the disk, git and the Toolchain are fakes.

- **Everything reads the same files**: the Draft, Effect's `FileSystem` and `TestGit`. Never give a run a Draft over other files: to change what it finds, such as the settings, change `files`. In `commands.test.ts`, `inMemory({ setUp: false })` is a Repo with no settings file, and `withSettings(text)` one with that text in it.
- **Each one is its own**, even in a block that has another: the layer is wrapped in `Layer.fresh`, so a test doesn't have to be.
- **Its Workspace patterns are in its `pnpm-workspace.yaml`**, which `TestRepo` writes from its `patterns` option, `apps/*` and `packages/*` unless given. A test that puts that file among `files` gives its own patterns there.
- **A test that runs a tool says what it answers**, with `exec`. Without it, running one is a defect naming the command. `jsdoc check` runs the compiler once a package has an example, and `dts check` once a public Library has declarations in `dist/`: `examplesIn` and `buildOf` in `commands.test.ts` give a package either, and `BUILT` is a Repo with both. A public Library with no `dist/` is a Finding of `dts check`, and so of `doctor`.
- **A failure while the Repo loads needs the real Toolchain**, which the fake one stands in for: that test runs `Services.layer` over the files of `inMemory`, with a process spawner that has nothing in it, so starting a tool is a defect.
- **repokit's templates are there with their real text**, in the Repo's `node_modules`, where an install puts them, and `lint check` reads comments with the real parser.

## Tests for a CLI

`TestCli.run(program, options)`, from `@camocado/clikit/testing`, runs a CLI in-process. `program` is what the entry point runs, short of the platform: `Command.run` with `CliKit.withRunMode`, `CliKit.layer` and the CLI's own layers. `TestCli.ts` documents its options and what it gives back.

- **Provide the platform to the test, never to the program**, usually with `layer(NodeServices.layer)` around the block: provided to the program, it would replace the scripted terminal and arguments.
- **A failed run doesn't fail the test**: assert on `code`. A run that dies on a defect exits 1 with nothing on stderr, so an assertion on stderr alone can pass over one. `run` in `commands.test.ts` fails the test instead.
- **A command runs over the real services behind it**, so a test fails when it asks them for the wrong thing: repokit's run over [a Repo in memory](#a-repo-in-memory), and no test replaces a method of a service. What a check finds comes from files that break its rule, and a failure from the fake disk or Toolchain. `jsdoc check` and `dts check` also need a compiler that answers as `exec`: `fakeCompiler`, unless the test is about what a compiler prints, or one that can't run.
- **A temporary Repo that runs the real `vp` or pnpm** gets `TestPnpm.devEngines(root)` in its root `package.json`, as in `packages/clikit/test/repo/Repo.test.ts`.

See `packages/clikit/test/CliKit.test.ts` and `packages/repokit/test/commands.test.ts`, each with a short wrapper that builds its program.

## Running the checks

- **`vpr test` is the run that counts**, as in CI. Under it, the first `vp` on the `PATH` is this Repo's own; under a plain `vp test`, quicker for one file, it is the global one, and the two don't have the same commands. So a test that finds a program on the `PATH` can pass one and fail the other.
- **Never `vp exec vp test`**, which fails a test of `lint check` on unchanged code: pnpm's launcher in `node_modules/.bin` sets `NODE_PATH`, so `vite-plus` is found in a Repo that hasn't installed it.
- **Run `vpr check` and `vpr test` one after the other.** Each builds first, so at the same time they write the same `dist/`, and one can fail with "Stale file handle". Side by side saves about two seconds.
- **After changing CliKit, run `vpr build`** before you typecheck repokit or run a test file of either alone: repokit and CliKit's own tests import CliKit's `dist/`, types included, so until then they are held to the old one. `vpr check` and `vpr test` do it for you.

## Looking at the built `rk`

Some failures show only in the built `rk`: the command tests run `rk` in-process, so they never reach the runtime that prints a failure nobody named. To see what a person would, run it in a throwaway Repo, with any arguments:

```sh
vpr rk:throwaway pkg check
vpr rk:throwaway --before 'chmod 000 package.json' pkg check
```

It builds first, then shows the run's exit code, stdout and stderr apart, and deletes the Repo. It exits 0 whatever `rk` exits with.

`--before`, given first, is shell that runs in the Repo before `rk`, which then starts from the folder it leaves the shell in. When it fails or exits, `rk` isn't run, and the script says so and exits 1. Use it to break something, or to add files:

| To see `rk` | `--before` |
| --- | --- |
| Refused a file or folder of the Repo | `chmod 000 package.json` |
| Refused one of its own install | `chmod 000 node_modules/@camocado/repokit/templates` |
| Where no Repo is set up, as for `rk init` | `rm -r .rk` |
| In a folder that has been deleted | `mkdir gone && cd gone && rmdir "$PWD"` |

The Repo is a git repository with no packages, and only `rk` is installed in it, so `doctor` reports its compiler missing.

It is for looking, not for asserting: a failure it shows gets a command test, or one of the entry point when only a process meets it, and the release check tests the packages as npm ships them.

## File names

Every TypeScript file under a `test/` folder, but data and declaration files, is one of two kinds:

- **A test**: `<module>.test.ts`, or `.spec.ts`, which Vitest runs too, in any folder but `test/utils/` and `test/fixtures/`. It is named for the module it tests, in that module's case. `Draft.test.ts` for `src/Draft.ts`, `docExamples.test.ts` for `src/repo/internal/docExamples.ts`. A test of no one module is camelCase, such as `commands.test.ts` for a CLI's commands. The lint package's tests are kebab-case, as all its files are (see [MODULES.md](./MODULES.md)).
- **A helper**: in `test/utils/`, which holds no tests, named in camelCase. Vitest would run one there.

Data a test reads, such as a fake package, goes in `test/fixtures/`, which the root `vite.config.ts` excludes from Vitest, so a fake package's own tests don't run. A declaration file, such as `env.d.ts`, may be anywhere in `test/`.

## Held by lint

- The lint plugin's tests have `camocado/no-internal-imports` off, in the root config: the plugin exports rules, not the modules they are in.
- A disable comment, for any rule, fails `vpr check` without a reason after `--` (`camocado/disable-reasons`), and when it silences nothing (`reportUnusedDisableDirectives`). Both are in `recommended`. `rk lint check` reports those that rule can't ([LINT.md](./repokit/LINT.md)).
- A file under a package's `test/`, but a declaration file, that is neither a test nor in `test/utils/` or `test/fixtures/` fails `vpr check`, so no test goes unrun for its name: `camocado/test-files`, in `recommended`.
- A test in `test/utils/` fails it by the same rule, and a test in a package's `src/` by `camocado/no-tests-in-src`, also in `recommended`.
- A test not in PascalCase or camelCase, or a helper not in camelCase, fails `vpr check`: `unicorn/filename-case`, by folder in the same config, as for `src/`. An app's tests, and `test/fixtures/`, are left alone.

Whether a test's name matches its module is not checked.
