# The `repo` submodule

`packages/clikit/src/repo`, imported as `@camocado/clikit/repo/<Module>` ([ADR-0006](../_adrs/0006-repo-primitives-are-a-clikit-submodule.md)): primitives for a CLI that works in a Repo, whatever its conventions. Each module's doc comment says what it holds.

- **What belongs here**: a module a CLI with different conventions could use unchanged. It names no folder, scope, setting, flag or command, and every edit goes through the Draft. repokit's conventions stay in repokit.
- **What npm packs from a package** (`Packlist`) is here, though only repokit asks it today: it depends on a manifest and npm's rules alone, which every CLI shares. It reads no disk, so a check gives it the manifest it has already read.
- **`Git` answers one question, which files git keeps**, and says nothing of what they are for: repokit picks the Markdown, the source and what is outside the skill folders itself. `TestGit`, in `testing`, gives the same answer from the `.gitignore` files in memory. What the two do alike with a list of files is in `internal/gitFiles.ts`, and `test/repo/Git.test.ts` runs one suite over both: a case a `.gitignore` can show goes there, and one only git knows, such as a conflict, below it.
- **A package manager** is a module exporting one `PackageManager.Definition`, so another is one new module and one entry in the list a CLI gives `Toolchain.layer`. A formatter is the same, with a `Formatter.Definition`. A definition's layer gives the service itself, for the Repo at `Root`, so a new question about a package manager goes in `PackageManager.Service` and each manager's module, and nowhere between.
- **`VitePlus.pnpm` lists packages with `vp pm ls`**, not `vp ls`: under `vpr` the Repo's own `vp` comes first on the path, and it lacks the short form.
- **Filesystem failures** are Effect's `PlatformError`, which has no `userMessage`: a CLI names them its own way, as repokit's `RepoError.draftFailed` does.
