# @camocado/repokit

The Usage docs of `@camocado/repokit`: `rk`, the CLI that manages a Repo. Its [README](../README.md) says what a Repo needs, how to install and set up `rk`, and what each command does: read it first. `rk --help` and `rk <command> --help` say the rest. These files hold what an agent needs on top, to run `rk` without a person at the terminal and to act on what it reports.

<!-- router -->
- [GLOSSARY.md](./GLOSSARY.md): the words `rk` uses in its help, Results and errors. Read before acting on one you would have to guess at.
- [RUNNING.md](./RUNNING.md): the flags to pass, what each exit code and stream holds, and how to preview, delete and retry. Read before running any `rk` command.
- [FINDINGS.md](./FINDINGS.md): what `rk doctor` holds a Repo to, and for each Finding `--fix` leaves, which fix to pick and which are a person's to decide. Open when a check fails, or before editing a `package.json` by hand.
<!-- /router -->
