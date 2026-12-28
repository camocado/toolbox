# Testing a CLI

Test a CLI through its commands, as a person runs them: the output, the exit code, the files changed and the questions asked. `@camocado/clikit/testing` runs it in-process, over files in memory and a terminal the test scripts. [commands.test.ts](../examples/todo/test/commands.test.ts) tests the `todo` CLI, with `@effect/vitest`.

## Running a command

`TestCli.run(program, { args, cwd, terminal })` runs `program`, the one the entry point runs, short of the platform, and gives back the exit code, stdout, stderr, how the program ended and what each Question drew.

- **Build the program as the entry point does**, from the same root command, which `make` in [Cli.ts](../examples/todo/src/Cli.ts) gives. It then runs the commands the bin runs, with only the Draft, the Repo's tools and the platform its own.
- **Import the CLI's modules as `#src/<path>`**, such as `#src/Cli`, never by a relative path into `src/`. A CLI exports nothing, so a test reaches it through its commands, never an `internal/` module.
- **Give the platform to the tests, never to the program**, with `layer(NodeServices.layer)` around them: on the program, it takes the place of the scripted terminal and arguments.
- **A run that fails doesn't fail the test**, so assert on `code`.
- **`cwd` is the folder the run starts in**, and so the Root, the folder the CLI shows paths from, unless the CLI gives a `rootMarker`.

## Files

- **`TestDraft.layer({ files })` is a Draft in memory**, holding `files` by absolute path. Provide it around the run, and leave it off the program, so the test reads what the run wrote from the same Draft. Its paths are those of the `Path` it is given, which the platform around the tests has. A test with no platform gives it Effect's `Path.layer`, whose paths are POSIX.
- **Code that also reads the disk directly**, with Effect's `FileSystem`, gets `TestFileSystem.layer({ files })` in place of `TestDraft`, with `Layer.fresh(Draft.layerFileSystem)` on it. Both then see the same files, and the doc comment on `TestFileSystem.layer` has the layer to copy.
- **`TestFileSystem.failNext({ path, reason })` makes the next use of a path fail**, such as with `"PermissionDenied"`, to test what the CLI says when the disk refuses it. A command that changes a file reads it first, so to fail the write, add `method: "writeFile"`. The error names the path: add `namesPath: false` for one that names none, or give the reason `"BadArgument"` for a rejected argument.
- **`TestFileSystem` has no symlinks, file modes, open files or streams.** A method it doesn't support stops the test and names itself: test that code in a temporary folder on the disk.
- **`TestGit.layer` stands in for `Git.layer`**, over the files of `TestFileSystem`: a test puts a `.gitignore` among them, in any folder, and what it names is left out. Its doc comment has the layer to copy. Only git shows what is tracked, or a folder that is no git repository: test those in a temporary folder on the disk.
- **A dry run is tested by reading the files after it**, which hold what they did before.

## A Repo's tools

A command that lists the Repo's packages, installs, formats or runs a tool gets `TestToolchain.layer({ packages, exec })` where the entry point gives `Toolchain.layer`. It is a `PackageManager` and a `Formatter` that spawn nothing. The tests of `todo all`, at the end of [commands.test.ts](../examples/todo/test/commands.test.ts), run on it.

- **Take the Toolchain's layer as an argument of the function that makes the root command**, as `make` in [Cli.ts](../examples/todo/src/Cli.ts) does, so a test can give its own. To read what ran, or make something fail, put `TestToolchain.layer` around the test, and give the CLI a layer that passes on what is there, such as `Layer.effect(PackageManager.PackageManager, PackageManager.PackageManager)`.
- **The Repo's files answer what pnpm reads from them**: put a `pnpm-workspace.yaml` among them for its Workspace patterns, catalogs and overrides, and a file in the root's `node_modules/.bin` for a tool that is installed. The doc comment on `TestToolchain.layer` has the layer to copy, with the files and the Draft.
- **`packages` is the folder of each package but the root**, such as `packages/web`: what a listing gives, with the root's own. A package the run creates isn't added to it, as pnpm doesn't list one until it installs.
- **`ran`, on the `TestToolchain` service, is what ran, in order**: each `ToolCall` is an `Install`, a `Format` with its files, or an `Exec` with its tool. A dry run runs no After-commit action, so it leaves out the installs and formats a real run has.
- **`exec` says what a tool answers**, its output and its exit code. Without it, running a tool stops the test and names the command.
- **`TestToolchain.failNext(TestToolchain.Failure.Install({ error }))` makes the next install fail**, to test what the CLI says then. `Packages`, `Format` and `Exec` do the same for a listing, a format and a tool that can't start. A tool that runs and finds errors is an answer of `exec`.

## Questions

- **Without `terminal`, nobody can answer**, which tests a refusal: the run fails, and stderr gives the command to run instead.
- **With one, the keys a person presses are queued before the run**, with Effect's `TestTerminal.inputKey` and `inputText`. A Question still open once they run out ends the run as Ctrl-C does.

## Messages

- **Check each message's wording in one test**, the one about that message. Other tests check the exit code, the Result's tag, or the part of the text that tells cases apart, so rewording a message breaks one test.
- **Check colour in a test about colour.** Runs have none unless given `colors: true`.

## A Repo on the disk

Only the real pnpm or Vite+ shows what they do with a Repo, such as the lockfile an install writes. A test that runs them needs a Repo on the disk, made in a temporary folder. Give its root `package.json` the `devEngines` that `TestPnpm.devEngines(root)`, from `@camocado/clikit/testing/TestPnpm`, reads from the root of your own Repo, so it runs on the pnpm already installed: without them, pnpm or `vp` looks one up on the registry, which can outlast a test's timeout.
