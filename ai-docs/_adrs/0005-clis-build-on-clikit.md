# CLIs build on CliKit, and repokit is only a program

CliKit holds what any CLI needs, and repokit holds its commands and the conventions they carry out. repokit exports nothing. Growing repokit into the shared base would mean one package fewer, but a second CLI would then depend on a program and its conventions.

A command changes files only through CliKit's `Draft`, never by writing them itself, so a dry run, a check and a real run share one path and a command that stops early has written nothing.

## Consequences

- What runs in a CLI imports no platform package. The program provides the `FileSystem`, as with Effect's `KeyValueStore.layerFileSystem`.
- A program that changes files without providing a `Draft` layer doesn't compile.
- Each package holds the errors it raises: none of repokit's are in CliKit.
