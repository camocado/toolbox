# +router.md Format

A folder's router is its `+router.md`: its entry point. Its job is navigation: an agent reads it on entering the folder and decides where to go next, so it stays short enough to read in full. Its name starts with `+`, which sorts before letters and `_`, so it is listed first in its folder, and is lowercase, so it stands apart from the folder's other docs, which are capital case.

## Structure

A new router starts like this. Once it is written, only its block is held to a rule: the title, the intro and the headings are the operator's to change.

```md
# {Folder Name}

{A line or two on what this folder is: where it sits, and who reads it.}

## Description

{What the folder is for. The operator's to write, or to have an agent expand; it may hold only a comment saying what to write.}

## Router

<!-- router -->
- [GLOSSARY.md](./GLOSSARY.md): terms specific to finance. Read before naming a concept here.
- [_adrs/](./_adrs/): decisions specific to finance. Read those touching your work.
- [bookkeeping/](./bookkeeping/+router.md): ledgers and reconciliations. Open for anything about recording transactions.
<!-- /router -->
```

## Rules

- **The block is the list.** Every file and folder directly inside this folder has one entry between `<!-- router -->` and `<!-- /router -->`, a line of the form `- [name](link): what it holds and when to open it`, and nothing else goes in the block. A link anywhere else in the router is prose and lists nothing. The markers are HTML comments, so they don't show where the router is rendered, and a checker reads the block alone.
- **Immediate children only.** What lies deeper is the child router's job. The one exception is the folder's counterpart kept elsewhere, such as a package's Usage docs, which gets an entry too.
- **The intro never restates the parent's line.** The parent already says when to open this folder; the intro helps once inside.
- **Relative Markdown links** (`[bookkeeping/](./bookkeeping/+router.md)`), never bare paths, so a link checker can verify them. A subfolder with its own router links to that router.
- **Updated in the same change.** Adding, renaming or removing a child updates this router in the same commit.

## Which folders have one

- The top of every docs folder: always.
- A subfolder inside one: once it contains subfolders of its own, unless a mode documents a fixed layout for it. The docs folder's top router then points at that layout.
