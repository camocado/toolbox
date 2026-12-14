# Modules

Adds to `references/MODULES.md` in the `typescript` skill.

## File names

A module's file name says whether it is public:

- **Public**: PascalCase, named for its namespace. `src/Draft.ts`, imported as `Draft`.
- **Internal**, anywhere under `internal/`: kebab-case, even when it holds a service or is imported as a namespace. `src/internal/repo/repo-error.ts`, imported as `RepoError`.

A module that moves into or out of `internal/` is renamed to match. Its test takes the module's file name: `repo.test.ts` for `internal/repo/repo.ts`.

Entry points, `index.ts` and `bin.ts`, stay lowercase.

`camocado/module-file-names` in `@camocado/oxlint` enforces the two cases, not the test names.
