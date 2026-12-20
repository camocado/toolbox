# .rk/settings.json marks a Repo rk manages

`rk` finds a Repo's root by the nearest `.rk/settings.json`, which `rk init` writes and the Repo commits. Every command but `rk init` fails without it, and none guesses a setting. `pnpm-workspace.yaml` would need no setup, but it says only that a Repo uses pnpm: not that `rk` manages it, nor which scopes and compiler it uses.

## Consequences

- The file marks the root, not the `.rk/` folder, so a stray folder marks nothing.
- Finding the root doesn't depend on the package manager, so supporting another one doesn't change it.
- `--help` works without the file.
