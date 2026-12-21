# AI-doc commands

The AI docs are what `AiDocs.PATTERNS` covers (`internal/repo/aiDocs.ts`): `ai-docs/`, each package's own `ai-docs/` under `packages/`, its Usage docs, and in `work/` what every area shares and each area's `_ai-docs/`, not what agents produce in an area.

## `ai-doc check`

- **Git says which files there are** (`gitFiles.ts`), so an ignored file is never scanned. A Repo with none of `ai-docs/`, `packages/` and `work/` runs no git.
- **Only inline links are checked**, `[text](path)`, the form AI docs use: Effect's `MarkdownParser` reads a reference link as text. It gives no line for a link either, so a Finding quotes the link as written, to search for.
- **A package's Usage docs link only to what it ships**: a link from its `ai-docs/` elsewhere in the Repo, or to a file of the package its `files` field leaves out, resolves here and breaks once the package is installed. The package is the folder the first `ai-docs/` under `packages/` is in, as `PATTERNS` finds them. What it ships is what `files` lists, read from the package's folder as npm reads it, plus what npm always packs: `package.json`, the README and the license. A folder ships when a file in it does. With no `files`, every file ships. This replaced the release check's test on the tarballs, so a link is caught before it is packed.
- **A `ROUTER.md` has one block, of entries alone, that links to each Markdown file and folder beside it** (see Routers, below). A router with no block, or one it can't read, gets that one Finding and no other: what it lists is unknown. A `.ts` file beside it needs no entry: the doc that uses it links to it. A folder counts as linked by a link to it or to a router in it, as `AiDocsRouter.leadsTo` says. An entry may lead out of the folder, such as a package's folder linking to its Usage docs, so where entries lead isn't checked.

## Routers

Every router has one structure, and every command that changes one does it through `internal/repo/aiDocsRouter.ts`: `area add`, `area rm`, and `pkg add` and `pkg make-public` for Usage docs. What a command or `ai-doc check` reads is the block alone, so a link in the description is prose, and no heading is looked for.

- **Three parts**, as `AiDocsRouter.make` writes every router `rk` creates:
  - **Under the title, a line or two on what the folder is**, which `rk` knows: where it is and who reads it.
  - **`## Description`, what the folder is for.** `rk` writes what it knows of that, such as an area's purpose or the `description` in a package's manifest, or nothing, and a hint after it, as an HTML comment, saying how to expand it. The description is the operator's from then on, to rewrite or have an agent expand: no command changes it again.
  - **`## Router`, the block**: the entries, one for each thing in its folder, between `<!-- router -->` and `<!-- /router -->`, each `- [name](link): what it holds and when to open it`. The markers are HTML comments, so they don't show where the router is rendered.

  A router written by hand needs only the block. What a person wrote around it is kept as it is.
- **Nothing is said in two routers**: what every area's `_inbox/`, `_outbox/` and `_tmp/` are for is in `work/GLOSSARY.md`, which `area add` writes with the first area, and the routers only name them.
- **An entry is found by where its links lead**, read as `ai-doc check` reads links, so `[a](a/)` and `[a/](./a/ROUTER.md#top)` are both the entry for `a/`.
- **A new entry goes in the block**: after its last entry that links to a router, or else after its last entry, or else first. A router with no block gains one at its end, under `## Router`; one with a block that can't be read is left for `ai-doc check` to report.
- **An entry already there is kept or replaced, as the caller says**: Usage docs keep one a person may have written, and `area add` replaces one an area deleted since left, since the purpose it is given is newer.

## `area add` and `area rm`

- **An area's files are code** (`areaFiles.ts`), not a folder of templates like a Starter: no tool checks a few lines of Markdown where they sit, so a function with its name typed beats a folder of files.
- **What is already there only gains lines**: `work/ROUTER.md` gains the area's entry, through `AiDocsRouter`, and `.gitignore` what it lacks. The command runs no tool, since a format could change lines of a router that were already there.
- **`area rm` keeps what every area shares**: the `.gitignore` lines, and `work/`'s own router and glossary, even once the last area goes.

## `clean`

- **It asks with `Ask.ConfirmTyped`**, as `area rm` does: git ignores what is in the inbox and temp folder, so nothing brings it back. Both plan before asking.
- **It reads the disk, not the Draft** (`internal/repo/clean.ts`): the Draft can't tell a symlink from what it leads to. A symlink is deleted, never followed.
- **The Draft holds one removal per entry directly in a folder**, not per file: each Draft read goes through every held change, and a temp folder can hold thousands of files.
- **It reads the folders again before it commits** and fails with `FoldersChanged` when they changed: a subfolder goes whole, so a file an agent added while the question waited would go unlisted.

Their tests run on a real temporary folder (`repoOnRealDisk`, in `commands.test.ts`): the in-memory Draft has no symlinks.
