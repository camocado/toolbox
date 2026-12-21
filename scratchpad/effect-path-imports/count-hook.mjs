// Counts the modules Node loads, and how many come from effect's dist, printed at exit to stderr.
import { registerHooks } from "node:module";

let all = 0;
let effect = 0;
registerHooks({
  load(url, context, next) {
    all++;
    if (url.includes("/effect/dist/")) effect++;
    return next(url, context);
  },
});
process.on("exit", () => process.stderr.write(`\nMODULES all=${all} effect=${effect}\n`));
