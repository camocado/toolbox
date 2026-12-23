/**
 * The `no-tests-in-src` rule: no test is in a package's `src/`, which holds
 * only what the package is built from. Tests go in its `test/` folder, where
 * `test-files` checks how they are named.
 */
import * as path from "node:path";
import { defineRule } from "vite-plus/lint/plugins";
import * as Packages from "../packages.ts";

/**
 * The rule, for a plugin's `rules`.
 *
 * @internal
 */
export const rule = defineRule({
  meta: {
    type: "problem",
    docs: { description: "No test is in a package's src/ folder." },
    messages: {
      inSrc:
        "{{file}} is a test in src/, which holds only what the package is built from: move it to the package's test/ folder, as <module>.test.ts.",
    },
  },
  createOnce(context) {
    return {
      Program(node) {
        const owner = Packages.ownerOf(path.dirname(context.filename));
        if (owner === undefined) return;
        const segments = Packages.segmentsIn(owner, context.filename);
        if (segments[0] !== "src" || !Packages.isTest(context.filename)) return;
        context.report({ node, messageId: "inSrc", data: { file: segments.join("/") } });
      },
    };
  },
});
