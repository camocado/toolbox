# Public packages share one version

Every Public package has the same version, as Effect's packages do, and a Release moves them all, even one that didn't change. The alternative, a version for each package, avoids Releases with no change in them, but then somebody has to work out which versions work together. `rk` relies on the shared version too: `rk pkg check --fix` adds CliKit to a CLI at `rk`'s own version.

## Consequences

- Until 1.0, a breaking change is a `minor` and anything else a `patch`, since a `major` on `0.x` jumps to `1.0.0`.
- Private packages aren't versioned and have no changelog.
