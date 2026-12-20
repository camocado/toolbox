# AI Docs

What agents know about this repo and its code. Each entry says what it holds and when to open it. A `.ts` file anywhere in `ai-docs/` is type-checked by `vpr check`, so examples here stay compiling.

- [GLOSSARY.md](./GLOSSARY.md): terms specific to this repo. Read before naming a concept.
- [CLIKIT.md](./CLIKIT.md): how CliKit, the base for this repo's CLIs, builds on Effect and the CLI practices in the `typescript-effect` skill. Read before working on a CLI.
- [EFFECT-PATTERNS.md](./EFFECT-PATTERNS.md): which Effect file, and which file here, shows each Effect pattern: errors, type IDs, context keys. Read before writing Effect code.
- [TESTING.md](./TESTING.md): where a test sits, what it checks, and how test files and helpers are named. Read before writing, moving or removing a test.
- [MODULES.md](./MODULES.md): how a module's file name shows whether it is public or internal. Read before adding, moving or renaming a module.
- [_adrs/](./_adrs/): decisions that are hard to reverse, and why. Read those touching your work.
- [ISSUE-TRACKER.md](./ISSUE-TRACKER.md): this repo's context for `use-issue-tracker`. Read before touching issues.
- [PULL-REQUESTS.md](./PULL-REQUESTS.md): how this repo titles pull requests. Read before opening or renaming one.
- [_tmp/](./_tmp/): throwaway files from agents' sessions, ignored by git. Put drafts and one-off scripts here; nothing in it is knowledge.
- [_outbox/](./_outbox/): finished files for a person to take and act on, ignored by git. Put one here when it is ready, and leave deleting it to the operator.
