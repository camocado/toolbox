# Testing

Where a test sits, what it checks, and how its files are named. Adds to the `tdd` skill and the `principle-test-behavior-not-implementation` skill, and overrides them where they disagree. How a test gets its layers is in `references/TESTING.md` of the `typescript-effect` skill.

## Seams

A test drives the code through a seam and checks what can be seen there. Each behaviour is tested at one seam: the one a person or a caller uses.

| Seam | Tests | Example |
| --- | --- | --- |
| A library's public API | Everything the library promises, through its exported modules | `packages/clikit/test/Draft.test.ts` imports `@camocado/clikit/Draft` |
| A CLI's commands, run with `TestCli.run` | What a person sees: output, exit code, the files changed, the questions asked | `packages/repokit/test/commands.test.ts` runs `rk` over a Repo in memory |
| An internal module, by exception | Logic with many cases that is cheap to reach below the CLI and slow through it, such as a decoder's table of inputs | `packages/repokit/test/model.test.ts` |
| A lint rule, through oxlint's rule tester | The rule's reports on code written for the test | `packages/oxlint/test/` |
| The release check | The Public packages as npm ships them, installed in a throwaway Repo | `packages/release-check/test/release.test.ts` |

**A behaviour `rk` shows is tested through `rk`.** A test of an internal module adds what the CLI can't show cheaply, and never repeats a case a command test already covers. A test or helper that imports `#src/` says why it tests below the seam, in a disable comment for the file or for the import (see Held by lint). A CLI exports no modules, so its command tests carry one too.

## What a test checks

- **One behaviour.** Assertions about different things are different tests.
- **Wording, where a person reads it.** A test that runs a CLI checks each message's exact text once, in the test about that message. Other tests check the code, or the part of the text that tells them apart. Colour is checked in a test about colour, never as escape codes elsewhere.
- **An error by its type, below a CLI.** Code that handles an error branches on its tag, not its message: `expect(error).toMatchObject({ _tag: "InvalidScope" })`.
- **An expected value from the requirement**, written out, never worked out the way the code works it out.

## Fakes and helpers

Fake only what the code reaches outside itself for: the disk, the terminal, a process, the clock. Use the real code for the rest.

| Need | Use |
| --- | --- |
| Files, through the Draft | `TestDraft.layer({ files })`, from `@camocado/clikit/testing` |
| A run of a CLI | `TestCli.run`, from the same |
| A file system, or the part of one a test needs | `FileSystem.layerNoop({ … })`, from `effect`: what is left out is an empty disk, where every read fails as `NotFound` and making anything is a defect |
| Part of a service of our own | `Layer.mock(Service)({ … })`, from `effect`: a member left out fails as `UnimplementedError` when called |
| The clock, or time passing | `TestClock`, from `effect/testing` |
| A fake one test file uses | Written in that file, at the bottom |
| A fake or fixture several files use | A helper in `test/utils/` |
| What only a disk or the real tools show: git, symlinks, empty folders, pnpm and vp | A command test on the real disk, never a test below the CLI: `repoOnRealDisk` in `packages/repokit/test/commands.test.ts` |

A helper's file is named in camelCase for what it gives, as an internal module is (#239), such as `testRepo.ts` for a Repo in memory, imported as `TestRepo`. CliKit's own `testing` modules are public, so a CLI built on it tests the same way.

## File names

Every TypeScript file under a `test/` folder is one of two kinds:

- **A test**: `<module>.test.ts`, named for the module it tests, in that module's case. `Draft.test.ts` for `src/Draft.ts`, `model.test.ts` for `src/internal/repo/model.ts`. A test of no one module is camelCase, such as `commands.test.ts` for a CLI's commands. The lint plugin's rule tests are kebab-case, as their rules' files are; its tests of a public module, such as `Presets.test.ts`, take the module's name.
- **A helper**: in `test/utils/`, where Vitest doesn't look for tests, named in camelCase.

Data a test reads, such as a fake package, goes in `test/fixtures/`.

## Held by lint

- A file under a package's `test/`, a test or a helper, that imports `#src/` fails `vpr check`: `camocado/no-internal-imports`, in `@camocado/oxlint`'s `recommended` config. Where it needs to, the file says why in oxlint's disable comment for the rule, either for the whole file, at its top:

  ```ts
  /* oxlint-disable camocado/no-internal-imports -- The new package name decoder's refusals, over a table of inputs. */
  ```

  or for the import on the next line:

  ```ts
  // oxlint-disable-next-line camocado/no-internal-imports -- <why this test needs the module>
  ```

  No test is exempt by its name, and adding one changes nothing in `oxlint.config.ts`. The lint plugin's tests have the rule off, in the root config: the plugin exports rules, not the modules they are in.
- A disable comment, for any rule, fails `vpr check` without a reason after `--` (`camocado/disable-reasons`), and when it silences nothing (`reportUnusedDisableDirectives`). Both are in `recommended`.
- A file under a package's `test/` that is neither a test nor in `test/utils/` or `test/fixtures/` fails `vpr check`, so no test goes unrun for want of `.test.ts`: `camocado/test-files`, in `@camocado/oxlint`'s `recommended` config.
- A test not in PascalCase or camelCase, or a helper not in camelCase, fails `vpr check`: `unicorn/filename-case`, by folder in the same config, as for `src/`. An app's tests, and `test/fixtures/`, are left alone.

Whether a test's name matches its module is not checked.
