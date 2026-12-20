# Code for working in a Repo is a submodule of CliKit

What any CLI working in a Repo could use is CliKit's `repo` submodule, `@camocado/clikit/repo`, not a package of its own. A CLI then has one dependency, and one that never imports `repo` bundles none of it, so a separate package would save nothing. A module belongs in `repo` only if a CLI with different conventions could use it unchanged: adding one later is cheap, and removing one after a Release breaks its users.

## Consequences

- `repo` names no folder, scope, setting, flag or command. It says which Workspace pattern matched a package, and the CLI decides what that means.
- A convention stays in repokit, even when another CLI could copy it.
