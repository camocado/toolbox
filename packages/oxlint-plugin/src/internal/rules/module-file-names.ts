/**
 * The `module-file-names` rule: a module's file name says whether it is
 * public.
 *
 * A public module is PascalCase, named for the namespace it is imported as:
 * `src/Draft.ts` is `import * as Draft`. A module anywhere under an
 * `internal/` folder of `src/` is kebab-case: `src/internal/run-mode.ts`.
 *
 * The rule leaves entry points, `index` and `bin`, and `.d.ts` files alone. A
 * package whose `package.json` has no `exports`, such as an app, has no public
 * modules, so only its internal ones are checked.
 */
import * as path from "node:path";
import { defineRule } from "vite-plus/lint/plugins";
import * as Packages from "../packages.ts";

const ENTRY_POINTS: ReadonlySet<string> = new Set(["index", "bin"]);

const PASCAL_CASE = /^[A-Z][A-Za-z0-9]*$/;
const KEBAB_CASE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const wordsOf = (name: string): ReadonlyArray<string> =>
  name
    .replace(/([a-z0-9])([A-Z])/g, "$1-$2")
    .replace(/([A-Z])([A-Z][a-z])/g, "$1-$2")
    .split(/[^A-Za-z0-9]+/)
    .filter((word) => word !== "");

const toKebab = (name: string) => wordsOf(name).join("-").toLowerCase();

const toPascal = (name: string) =>
  wordsOf(name)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join("");

/** The module a file holds, or `undefined` for a file whose name the rule leaves alone. */
const moduleAt = (filename: string) => {
  const owner = Packages.ownerOf(path.dirname(filename));
  if (owner === undefined || filename.endsWith(".d.ts")) return undefined;
  const [root, ...folders] = path.relative(owner, path.dirname(filename)).split(path.sep);
  if (root !== "src") return undefined;
  const file = path.basename(filename);
  // Up to the first dot, so `Draft.test.ts` is named as `Draft.ts` is.
  const [name = ""] = file.split(".", 1);
  if (ENTRY_POINTS.has(name)) return undefined;
  const internal = folders.includes("internal");
  if (!internal && !Packages.listingOf(owner).hasExports) return undefined;
  return { file, name, extension: file.slice(name.length), internal };
};

/**
 * The rule, for a plugin's `rules`.
 *
 * @internal
 */
export const rule = defineRule({
  meta: {
    type: "suggestion",
    docs: { description: "Public modules are PascalCase files, and internal ones kebab-case." },
    messages: {
      public:
        "{{file}} is a public module, so its name is PascalCase: rename it to {{renamed}}, or move it under internal/.",
      internal:
        "{{file}} is an internal module, so its name is kebab-case: rename it to {{renamed}}.",
    },
  },
  createOnce(context) {
    return {
      Program(node) {
        const module = moduleAt(context.filename);
        if (module === undefined) return;
        const { file, name, extension, internal } = module;
        if ((internal ? KEBAB_CASE : PASCAL_CASE).test(name)) return;
        const renamed = (internal ? toKebab(name) : toPascal(name)) + extension;
        context.report({
          node,
          messageId: internal ? "internal" : "public",
          data: { file, renamed },
        });
      },
    };
  },
});
