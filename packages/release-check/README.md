# @repo/release-check

The release check. It proves the Public packages work once installed, as from npm, not only inside this Repo. It packs each one from its build, installs the tarballs into a throwaway Repo outside this one, and runs them from `node_modules` as another Repo would. Its tests cover `rk` installed alone, building a package `rk` created, and importing each Library by its subpaths. They also run the example in CliKit's README, and link the Package skills of CliKit and repokit into the throwaway Repo with `skills sync`, as a person would.

It is private, and a `vp test` suite like any other. `vpr test` runs it, after building every package. To run it alone, build first:

```sh
vpr build
vp test run packages/release-check
```
