/**
 * The `no-subpath-imports-in-src` rule: a module in a package's `src/` imports
 * another by its relative path, never as `#src/<path>`.
 *
 * `#src/*` is for tests. It leads to `src/`'s TypeScript, which the build in
 * `dist/` never imports and Node won't run from `node_modules`, so an import
 * of it in `src/` breaks once the package is installed.
 *
 * A test in `src/` is left alone: `no-tests-in-src` says to move it to
 * `test/`, where `#src/` is right.
 */
import * as path from "node:path";
import { defineRule } from "vite-plus/lint/plugins";
import * as Packages from "../packages.ts";
import * as Specifiers from "../specifiers.ts";

/**
 * The rule, for a plugin's `rules`.
 *
 * @internal
 */
export const rule = defineRule({
  meta: {
    type: "problem",
    docs: { description: "A module in src/ imports another by its relative path, not as #src/." },
    messages: {
      subpath:
        "'{{specifier}}' is for tests only, and breaks once the package is installed: import '{{relative}}'.",
    },
  },
  createOnce(context) {
    let owner: string | undefined;
    return Specifiers.everySpecifier({
      onFile: () => {
        const { filename } = context;
        const dir = Packages.ownerOf(path.dirname(filename));
        const inSrc = dir !== undefined && Packages.segmentsIn(dir, filename)[0] === "src";
        owner = inSrc && !Packages.isTest(filename) ? dir : undefined;
      },
      check: (specifier, node) => {
        if (owner === undefined || !specifier.startsWith("#src/")) return;
        const target = path.join(owner, `${specifier.slice(1)}.ts`);
        const to = path.relative(path.dirname(context.filename), target).split(path.sep).join("/");
        context.report({
          node: node.parent ?? node,
          messageId: "subpath",
          data: { specifier, relative: to.startsWith(".") ? to : `./${to}` },
        });
      },
    });
  },
});
