# AI-doc commands

The AI docs are what `AiDocs.PATTERNS` covers (`internal/repo/aiDocs.ts`): `ai-docs/`, each package's own `ai-docs/` under `packages/`, its Usage docs, and in `work/` what every area shares and each area's `_ai-docs/`, not what agents produce in an area.

## `ai-doc check`

- **Git says which files there are** (`gitFiles.ts`), so an ignored file is never scanned. A Repo with none of `ai-docs/`, `packages/` and `work/` runs no git.
- **Only inline links are checked**, `[text](path)`, the form AI docs use: Effect's `MarkdownParser` reads a reference link as text. It gives no line for a link either, so a Finding quotes the link as written, to search for.
- **A package's Usage docs link only inside the package**: a link from its `ai-docs/` to anywhere else in the Repo resolves here, and breaks once the package is installed. The package is the folder the first `ai-docs/` under `packages/` is in, as `PATTERNS` finds them, so its README, at `../README.md`, is in it.
- **A `ROUTER.md` links to each Markdown file and folder beside it.** A `.ts` file beside it needs no line: the doc that uses it links to it.

## `area add` and `area rm`

- **An area's files are code** (`areaFiles.ts`), not a folder of templates like a Starter: no tool checks a few lines of Markdown where they sit, so a function with its name typed beats a folder of files.
- **What is already there only gains lines** (`areas.ts`), and the command runs no tool, since a format could change lines of a router that were already there.
- **`area rm` keeps what every area shares**: the `.gitignore` lines, and `work/`'s own router and glossary, even once the last area goes.

## `clean`

- **It asks with `Ask.ConfirmTyped`**, as `area rm` does: git ignores what is in the inbox and temp folder, so nothing brings it back. Both plan before asking.
- **It reads the disk, not the Draft** (`internal/repo/clean.ts`): the Draft can't tell a symlink from what it leads to. A symlink is deleted, never followed.
- **The Draft holds one removal per entry directly in a folder**, not per file: each Draft read goes through every held change, and a temp folder can hold thousands of files.
- **It reads the folders again before it commits** and fails with `FoldersChanged` when they changed: a subfolder goes whole, so a file an agent added while the question waited would go unlisted.

Their tests run on a real temporary folder (`repoOnRealDisk`, in `commands.test.ts`): the in-memory Draft has no symlinks.
