# Commands ask questions through CliKit's Ask, not Effect's fallback prompts

A command on CliKit asks for missing input from its handler, through `Ask`. Effect's `Flag.withFallbackPrompt` and `Argument.withFallbackPrompt` would be less code of our own, but they run while Effect parses the command line, before the handler starts. So they can't ask a question that depends on an earlier answer, such as whether to install a new package in the Repo, asked only for a CLI, and they can't use the CLI's own services, such as `Repo`: an effect that builds a fallback prompt gets only the platform's (`FileSystem`, `Path`, `Terminal`, `ChildProcessSpawner`, `Stdio`). Using both would give two ways to prompt, so CliKit keeps one.

## Consequences

- When nobody can answer, the command fails with `MissingInput`, which gives the whole command to run with every missing parameter in it. Effect reports a missing parameter as a parse error, one at a time.
- `Ask` decides when to ask. Effect still draws the question, except where ADR-0004 allows a prompt of our own.
- Effect's `--wizard` is off, since it is a second way to prompt.
- Revisit if Effect's prompts can run from a handler's answers and services.
