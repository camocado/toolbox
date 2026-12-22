# Asking

A **Question** is a prompt a command's handler asks, with `Ask`, when the flag or argument that answers it wasn't given. [examples/asking.ts](../examples/asking.ts), `todo rm`, asks for a task, then confirms.

## Run modes

- **`--no-input` alone decides whether a run may ask.** `--json` changes only what is printed: a person at a terminal can answer a Question and get JSON. A run whose stdin or stdout isn't a terminal never asks, whatever its flags.
- **A handler reads neither flag.** `Ask` and `Output.command` do.
- **Every Question needs a flag or argument that answers it**, or an agent or CI can't run the command. `Ask` takes that parameter as `param`, so there is no asking without one.
- **When nobody can answer, the Question fails with a refusal**, which gives the whole command to run instead, with a placeholder for each value still missing, such as `todo rm <task> --auto-confirm`.

## Declaring the parameter

- **Make it optional to Effect**, with `Flag.optional` or `Argument.optional`, or `Flag.atLeast(0)` for one that repeats. A required one fails while the command line parses, before the handler can ask.
- **Mark when it is asked, last in the pipe.** A combinator after the mark drops it from the type, and the Question no longer compiles.
  - `Ask.ifMissing`: every run needs it. A refusal names each one still missing, so the caller fixes them all at once.
  - `Ask.conditionally`: only some runs need it, as an earlier answer decides. A refusal names it only when it is the one asked.
- **Give the Question the same parameter the command declares**, and what it parsed as `provided`.
- **Ask only with `Ask`.** Effect's `withFallbackPrompt` asks while the command line parses: it can't depend on an earlier answer, and its failure gives no command to run instead.

## Choosing the Question

| For | Use |
| --- | --- |
| Text | `Ask.String`, with `validate` to refuse an answer and ask again |
| One of some values | `Ask.Select`, or `Ask.MultiSelect` for several |
| A setting that is on or off | `Ask.Toggle` |
| Leave to make a change that is easy to undo | `Ask.Confirm` |
| One that is hard to undo | `Ask.ConfirmToggle` |
| One that can't be undone | `Ask.ConfirmTyped` |
| Anything else | `Ask.Prompt`, with any Effect prompt |

- **Check a value that was given.** `validate` and the choices apply only to an answer: `todo rm nonsense` reaches the handler as it is.
- **`Ask.MultiSelect` without a `min` gives an empty list** when nobody can answer, where the others refuse. Set `min: 1` when the command needs one.
- **Keep messages plain.** Effect's prompts count colour codes as width. Only the descriptions of an `Ask.Select` and a Question's `textBefore` may be styled.

## Confirming

- **Use `Confirmation.confirm`, not the Question alone**: it answers yes under `--auto-confirm`, and in a dry run, which changes nothing. Declare `Confirmation.flag` as `autoConfirm`.
- **It needs to know whether this is a dry run**, so a command without `--dry-run` that confirms provides that: `Effect.provideService(DryRun.DryRun, false)`.
- **Look first, then confirm.** Find what would change, and fail on what is wrong, before asking for leave to change it.
- **A no is a success with nothing changed**, not a failure. Give it a case of its own in the Result, such as `Aborted`, and commit nothing.
