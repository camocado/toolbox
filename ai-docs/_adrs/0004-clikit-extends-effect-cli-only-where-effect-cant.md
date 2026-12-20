# CliKit extends effect/cli only where Effect can't

CliKit adds to `effect/cli` only what Effect can't do, and leaves the rest to Effect: parsing, help, errors and how they print, exit codes and interruption. The alternative, a framework of our own with its own runner and error model, could shape all of that to our needs, but anyone writing a CLI would have to learn it beside Effect's.

The same holds for prompts. Before extending one, compare wrapping Effect's prompt with drawing our own on `Prompt.Custom`. Wrap when only the words, default, validation or answer change. Use `Prompt.Custom` when what is drawn or what the keys do must change, and only when that is worth owning its keys, paging and redrawing.

## Consequences

- An error is a plain `Schema.TaggedError` that Effect prints. It carries no styled text or exit code of CliKit's.
- A failure is never printed as JSON: under `--json` it goes to stderr as text, and only a Result goes to stdout.
- A bare command group shows help and exits 0, as Effect's does.
