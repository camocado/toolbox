# A CLI never shares instances with a Repo's own code

A CLI that runs code from the Repo it works in, such as the Repo's own commands or a config file, runs it across a worker or process boundary, and the two sides exchange only Schema-encoded data. We chose this over loading that code into the CLI's process with the CLI's dependencies kept external, so both share one copy of Effect and CliKit, because a bundled CLI (ADR-0007) has its own copies: two copies make `instanceof`, `Schema.is` and service lookups fail without an error, and keeping them shared costs most of the bundle's startup. Code that only hands the CLI plain data and functions, as Vite's plugin hooks do, may run in-process.

## Consequences

- What Repo code can do is what the protocol carries, never the CLI's live services.
- The cost of loading Effect is paid only when Repo code runs, in its worker.
