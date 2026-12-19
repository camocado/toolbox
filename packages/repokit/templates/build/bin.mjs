#!/usr/bin/env node
// A CLI's stub, which each of its bins runs: it runs the bundle its build writes. rk writes and keeps this
// file: `rk pkg check` reports a change to it, and `rk pkg check --fix` writes it back.
import { existsSync, readFileSync } from "node:fs";
import * as NodeModule from "node:module";

const bundle = new URL("../dist/bin.mjs", import.meta.url);
if (!existsSync(bundle)) {
  const { name } = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  process.stderr.write(`ERROR\n  ${name} isn't built: run vpr build\n`);
  process.exit(1);
}
// The bundle's source map ships beside it, but stays off: reading it slows every
// start. A trace from a crash still maps to the TypeScript source through it, and
// NODE_OPTIONS=--enable-source-maps prints one that way.
// From the second run on, the bundle loads compiled from the cache.
NodeModule.enableCompileCache();
await import(bundle.href);
