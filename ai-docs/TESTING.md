# Testing

Where a test sits, what it checks, and how its files are named. Adds to the `tdd` skill and the `principle-test-behavior-not-implementation` skill, and overrides them where they disagree. How a test gets its layers is in `references/TESTING.md` of the `typescript-effect` skill.

## Seams

A test drives the code through a seam and checks what can be seen there. Each behaviour is tested at one seam: the one a person or a caller uses.

| Seam | Tests | Example |
| --- | --- | --- |
| A library's public API | Everything the library promises, through its exported modules | `packages/clikit/test/Draft.test.ts` imports `@camocado/clikit/Draft` |
| A CLI's commands, run with `TestCli.run` | What a person sees: output, exit code, the files changed, the questions asked | `packages/repokit/test/commands.test.ts` runs `rk` over a Repo in memory |
| A module below the commands, by exception | Logic with many cases that is cheap to reach below the CLI and slow through it, such as a decoder's table of inputs | `packages/repokit/test/Model.test.ts` |
| A lint rule, through oxlint's rule tester | The rule's reports on code written for the test | `packages/oxlint/test/` |
| The release check | The Public packages as npm ships them, installed in a throwaway Repo, and the Package skills as `skills sync` links them from the tarballs | `packages/release-check/test/release.test.ts` |

**A behaviour `rk` shows is tested through `rk`.** A test of a module below the commands adds what the CLI can't show cheaply, and never repeats a case a command test already covers. A test or helper that imports an `internal/` module says why it tests below the seam, in a disable comment on the import (see Held by lint).

The tests in a Package skill, such as `packages/clikit/skills/camocado-clikit/examples/todo/test/commands.test.ts`, are examples that ship with it. `vpr test` runs them too, so the examples they drive are held to what they do, and not only to their types.

## What a test checks

The `tdd` skill's rules, with one more: colour is checked in a test about colour, never as escape codes in another.

## Fakes and helpers

Fake only what the code reaches outside itself for: the disk, the terminal, a process, the clock. Use the real code for the rest. Effect's own fakes are in the `typescript-effect` skill's `references/TESTING.md`.

| Need | Use |
| --- | --- |
| Files, through the Draft | `TestDraft.layer({ files })`, from `@camocado/clikit/testing` |
| A run of a CLI | `TestCli.run`, from the same |
| A fake one test file uses | Written in that file, at the bottom |
| A fake or fixture several files use | A helper in `test/utils/` |
| What only a disk or the real tools show: git, symlinks, empty folders, pnpm and vp | A command test on the real disk, never a test below the CLI: `repoOnRealDisk` in `packages/repokit/test/commands.test.ts` |

A helper's file is named in camelCase for what it gives, as an internal module is, such as `testRepo.ts` for a Repo in memory, imported as `TestRepo`. CliKit's own `testing` modules are public, so a CLI built on it tests the same way.

## Tests for a CLI

`TestCli.run(program, options)`, from `@camocado/clikit/testing`, runs a CLI in-process. `program` is what the entry point runs, short of the platform: `Command.run` with `CliKit.withRunMode`, `CliKit.layer` and the CLI's own layers. `TestCli.ts` documents its options and what it gives back.

- **Provide the platform to the test, never to the program**, usually with `layer(NodeServices.layer)` around the block: provided to the program, it would replace the scripted terminal and arguments.
- **A failed run doesn't fail the test**: assert on `code`.
- **A command runs over the real services behind it**, so a test fails when it asks them for the wrong thing: repokit's run over the real `Repo` in memory (`packages/repokit/test/utils/testRepo.ts`). Replace a method only to force what the files can't, such as what a compiler found.
- **A temporary Repo that runs the real `vp` or pnpm** gets `TestPnpm.devEngines(root)` in its root `package.json`, as in `packages/clikit/test/repo/Repo.test.ts`: without it, a cold cache sends pnpm to the registry, which can outlast the 5s timeout.

See `packages/clikit/test/CliKit.test.ts` and `packages/repokit/test/commands.test.ts`, each with a short wrapper that builds its program.

## File names

Every TypeScript file under a `test/` folder is one of two kinds:

- **A test**: `<module>.test.ts`, named for the module it tests, in that module's case. `Draft.test.ts` for `src/Draft.ts`, `docExamples.test.ts` for `src/repo/internal/docExamples.ts`. A test of no one module is camelCase, such as `commands.test.ts` for a CLI's commands. The lint package's tests are kebab-case, as all its files are (see [MODULES.md](./MODULES.md)).
- **A helper**: in `test/utils/`, where Vitest doesn't look for tests, named in camelCase.

Data a test reads, such as a fake package, goes in `test/fixtures/`.

## Held by lint

- What a file under a package's `test/`, a test or a helper, imports from the package fails `vpr check` when it is written another way. The rules are `@camocado/oxlint`'s, in its `recommended` config:

  | It imports | As | Rule |
  | --- | --- | --- |
  | A Library's public module | The package's name, such as `@camocado/clikit/Draft` | `camocado/library-imports-by-name` |
  | Any module of a CLI or an app | `#src/<path>`, never a relative path | `camocado/no-relative-src-imports` |
  | An `internal/` module, the root's or a source folder's | `#src/<path>` too, with a comment that says why | `camocado/no-internal-imports` |

  The message of `no-internal-imports` lists what must hold for a test to import one. When it does, the reason goes above that import:

  ```ts
  // oxlint-disable-next-line camocado/no-internal-imports -- <the contract, and why the public API can't reach its cases>
  ```

  Each import has its own: `camocado/disable-reasons` reports a comment that turns the rule off for the whole file. It can't report one that turns every rule off, `/* oxlint-disable */`, which silences it too: look for that in review. The lint plugin's tests have the rule off, in the root config: the plugin exports rules, not the modules they are in.
- A disable comment, for any rule, fails `vpr check` without a reason after `--` (`camocado/disable-reasons`), and when it silences nothing (`reportUnusedDisableDirectives`). Both are in `recommended`.
- A file under a package's `test/` that is neither a test nor in `test/utils/` or `test/fixtures/` fails `vpr check`, so no test goes unrun for want of `.test.ts`: `camocado/test-files`. So does a test in a package's `src/`: `camocado/no-tests-in-src`. Both are in `recommended`.
- A test not in PascalCase or camelCase, or a helper not in camelCase, fails `vpr check`: `unicorn/filename-case`, by folder in the same config, as for `src/`. An app's tests, and `test/fixtures/`, are left alone.

Whether a test's name matches its module is not checked.
