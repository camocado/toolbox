// Rewrites named imports from a barrel into one namespace import per module, by its own path:
// `import { Effect, pipe } from "effect"` becomes `import * as Effect from "effect/Effect"` and
// `import * as Function from "effect/Function"`, naming each file whose calls to fix by hand.
// Safe to rerun. Usage: node codemod.mjs <file.ts>...
import { readFileSync, writeFileSync } from "node:fs";

const BARRELS = new Set([
  "effect",
  "effect/cli",
  "effect/process",
  "effect/testing",
  "@effect/platform-node",
  "@camocado/clikit",
  "@camocado/clikit/repo",
  "@camocado/clikit/testing",
  "@camocado/clikit/pack",
]);
// The only names a barrel exports that aren't modules: the effect root's re-exports of Function.
const ROOT_FUNCTIONS = new Set(["absurd", "cast", "flow", "hole", "identity", "pipe"]);
const IMPORT = /^import(\s+type)?\s*\{([^}]*)\}\s*from\s*"([^"]+)";?[ \t]*$/gm;

let changed = 0;
for (const file of process.argv.slice(2)) {
  const source = readFileSync(file, "utf8");
  const next = source.replace(IMPORT, (whole, declType, list, spec) => {
    if (!BARRELS.has(spec)) return whole;
    const lines = [];
    const functions = [];
    for (const raw of list.split(",").map((s) => s.trim()).filter(Boolean)) {
      const m = /^(type\s+)?(\w+)(?:\s+as\s+(\w+))?$/.exec(raw);
      if (!m) throw new Error(`${file}: can't read specifier "${raw}" from "${spec}"`);
      const [, itemType, name, alias] = m;
      const isType = Boolean(declType || itemType);
      if (spec === "effect" && ROOT_FUNCTIONS.has(name)) {
        functions.push(`${isType && !declType ? "type " : ""}${alias ? `${name} as ${alias}` : name}`);
        continue;
      }
      lines.push(`import${isType ? " type" : ""} * as ${alias ?? name} from "${spec}/${name}";`);
    }
    // The lint wants Function as a namespace too, so `pipe(` becomes `Function.pipe(`: by hand.
    if (functions.length) {
      lines.push(`import * as Function from "effect/Function";`);
      console.log(`${file}: call ${functions.join(", ")} as Function.<name>`);
    }
    return lines.join("\n");
  });
  if (next === source) continue;
  // Drop a line the rewrite duplicated, such as a second `import * as Effect from "effect/Effect"`.
  const deduped = next
    .split("\n")
    .filter((line, i, all) => !(line.startsWith("import") && all.indexOf(line) !== i))
    .join("\n");
  writeFileSync(file, deduped);
  changed++;
}
console.log(`changed ${changed} file(s)`);
