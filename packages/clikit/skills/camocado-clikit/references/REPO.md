# Working in a Repo

A **Repo** is the repository a CLI works in: one root, its packages, and how they depend on each other. `@camocado/clikit/repo` holds what a CLI that works in one needs, whatever that Repo's own conventions. Use these modules rather than reading `pnpm-workspace.yaml` or walking folders yourself. [All.ts](../examples/todo/src/commands/All.ts), `todo all`, lists the tasks of every package.

## Which module to read

Each is a file in `node_modules/@camocado/clikit/src/repo/`, such as `Repo.ts`.

| To | Read |
| --- | --- |
| List the packages, with their folders and manifests, or read one the run has just created | `Repo` |
| Find where a new package can go, or which folders a Workspace pattern matches or excludes | `WorkspacePattern`, with the patterns `PackageManager` gives |
| Read or edit a `package.json`, or the dependencies it lists, and tell which are Repo dependencies | `PackageJson` |
| Find a name's scope, the commands in `bin`, or the entry points in `exports` | `PackageJson` |
| Read or edit a `tsconfig.json` | `TsConfig` |
| Find which packages depend on which, why one has another, or a cycle | `DependencyGraph` |
| Find an order to build packages in | `DependencyGraph`, with Effect's `Graph.topo`, which gives each package before those it depends on, so reverse it. `VitePlus.buildOrderFields` is the fields `vp run -r` follows |
| Install, run a tool the Repo has installed, or tell whether it has one | `PackageManager` |
| Read the Repo's catalogs, or the version each of its overrides comes to | `PackageManager` |
| Format files | `Formatter` |
| Find which package manager and formatter the Repo uses | `Toolchain`, given `VitePlus` or `Pnpm` |
| Find the files to check or change across the Repo, less what it ignores | `Git` |
| Copy a folder of files the CLI ships into the Repo | `Template` |
| Tell whether npm would pack a file | `Packlist` |

## Setting it up

- **`Repo.layer` is the Repo at `CliKit.Root`**, the folder the CLI was run in, or the nearest one holding its `rootMarker`, so a CLI that works on a Repo from anywhere inside it gives `CliKit.layer` a `rootMarker`, such as `pnpm-workspace.yaml`.
- **It needs a `PackageManager`**, which `Toolchain.layer` provides, along with a `Formatter`: the tools the Repo uses, found from the Repo itself. `Toolchain.layer` takes the package managers the CLI supports: `VitePlus.pnpm`, for pnpm run through Vite+, or `Pnpm.packageManager`, for pnpm on its own. A Repo on another fails, naming the one it found. Give it `formatters`, such as `VitePlus.formatter`, to format what the CLI writes.
- **A path from `Git.files` that ends in `/` is a folder**: a submodule, or another git repository inside this one. Every other path is a file.
- **`Git.layer` is git at `CliKit.Root`.**
- **Take `Toolchain.layer` and `Git.layer`, or the layer they go into, as an argument of the function that makes the root command**, as [Cli.ts](../examples/todo/src/Cli.ts) takes the first, since a test puts `TestToolchain.layer` and `TestGit.layer` in their place ([TESTING.md](TESTING.md)).
- **Provide them on the commands that need them**, with `Command.provide`. Building `Toolchain.layer` reads the Repo, so on the root command it would fail every command run outside one, `--help` aside.

## Using it

- **`repo.packages` reads each manifest through the Draft**, as the run has left it: the root's first. `manifest` holds the fields CliKit decodes, `json` the whole file.
- **A package's `dir` is where it is, as two paths.** Read and write files with `dir.absolute`. Show a person `dir.relative`, its path from the root, with `/` on every machine and `.` for the root.
- **A package the run has just created isn't in `repo.packages`**, since the package manager hasn't listed it. `repo.at(absolute)` reads it through the Draft. Once a dry run commits, the package is gone from the Draft too, so for its `dir` use `repo.dirOf(absolute)`, which reads nothing.
- **Edit a manifest with `PackageJson.edit`**, or `setDependency` and `removeDependency` for one dependency. They go through `Json.edit`, so keys CliKit doesn't know, and the order of every key, stay as they were.
- **Read a field from `manifest`**, not `json`, when CliKit decodes it: `exports`, `imports`, `license` and `publishConfig` are among them. One of the wrong shape fails the read with `InvalidPackageJson`, which names the file and the field, and one that is `null` is the same as one left out, so a command has no shape left to check.
- **`PackageJson.entryPoints(manifest)`** gives each subpath `exports` opens, so not one blocked with `null`, and `.` for a lone target or conditions. It is empty both with no `exports`, when every file can be imported, and with `exports` that open nothing, when none can: `manifest.exports` tells them apart. To ask whether a package has any module to import, leave out `PackageJson.manifestEntryPoint`, its own `package.json`.
- **`PackageJson.binNames(manifest)`** gives the commands npm installs, whether `bin` is a map or a lone file, which takes the package's name. Either is without its scope, as npm has it. **`PackageJson.splitName(name)`** gives the scope, an `Option`, and the rest.
- **`packageManager.overrides` gives what each override comes to**, by its key as written, such as `vite@*`: one that names a catalog, or with `$` one of the root's dependencies, is already followed. A catalog is read for the package overridden, even when `$` led to it. One that names what isn't there is left out.
- **A Repo dependency** is one package depending on another of the same Repo, declared with the `workspace:` protocol. `PackageJson.isRepoDependency` tells one from a dependency from npm, whatever form the specifier takes, and `PackageJson.repoDependencies` lists a manifest's.
- **`DependencyGraph.make` follows every dependency on a name in the Repo**, one with a version from npm included. Give it `where: PackageJson.isRepoDependency` to follow Repo dependencies alone.
- **`DependencyGraph.shortestPath` is why one package has another**, an `Option` of the packages from the first to the second. **`DependencyGraph.shortestCycles`** gives one cycle for each group of packages that all depend on each other, so each problem is reported once: the packages around it, with the first repeated last. It is a shortest of those through the group's first package, so a shorter one that leaves that package out isn't given.
- **A Workspace pattern** is one of the folder patterns a Repo lists its packages with, such as `packages/*`. Each package carries those that match it, as `patterns`.
- **`WorkspacePattern.newPackageDirs(patterns)` is where a new package can go**: the folder of each pattern that is a plain folder and then `*`, `**` or `**/*`, such as `packages/*`, or each folder of `{apps,packages}/*`, so the package is listed whatever its name. `packages/ui-*` and `packages/*/*` give none. A pattern that excludes, such as `!packages/old-*`, takes no folder out, so once the package has a name, refuse one that `WorkspacePattern.excluding` gives a pattern for: the package manager wouldn't list it.
- **`WorkspacePattern.takesNewPackage` says whether a folder a person gives can hold a new package**, whatever its name. It may be none of `newPackageDirs`, as `packages/tooling` is for `packages/**`.
- **Compare a folder a person gives with `WorkspacePattern.trimmed`**, which takes off the `./` and the `/` they may write around it, as it does for a pattern.
- **`git.files` is every file git tracks or would add**, each from the Root, sorted, less any the run has removed. Filter it for the files a command is about. It leaves out a `node_modules` whether or not the Repo ignores it, and fails outside a git repository, so read it before the first change is held.
- **Install and format once the files are written**: queue `packageManager.install` and `formatter.format(files)` as After-commit actions ([CHANGES.md](CHANGES.md)), so a dry run lists them and runs neither.
- **A Repo that uses no formatter the CLI supports still has a `Formatter`**: its `format` does nothing, so a command that formats directly needs no check, and its `name` is none. A dry run lists an After-commit action by its label, whatever it does, so queue a format only when there is a `name`, and it lists none that wouldn't happen.
- **Check for a tool before running it**, to say how to install it: `packageManager.isInstalled("tsc")`, then `packageManager.exec(["tsc", "--noEmit"])`.
- **Files the CLI copies in** ship with the CLI. `Template.read` gives each one's text by its path, for the command to change, such as a name, and write through the Draft.
- **A failure reading the disk is Effect's `PlatformError`**, which has no `userMessage`: map it to an error of the CLI's own ([COMMANDS.md](COMMANDS.md)).
