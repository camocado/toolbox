/**
 * The `test-files` rule: every file in a package's `test/` folder is a test
 * or a helper, so none goes unrun, and no test is in its `src/`.
 *
 * Vitest runs only files named `*.test.ts`, so a test named otherwise passes
 * by never running. A test is `<module>.test.ts`, in any folder of `test/`;
 * a helper is in `test/utils/`, where Vitest doesn't look; data a test reads,
 * whatever it is, is in `test/fixtures/`. The rule reports any other file.
 *
 * `src/` is what a package builds and ships, so a test there is reported too.
 *
 * The `test/` folder is the package's own, beside its `package.json`, so a
 * folder named `test` above the package, or inside its `src/`, is not one.
 */
import * as path from "node:path";
import { defineRule } from "vite-plus/lint/plugins";
import * as Packages from "../packages.ts";

/** A file Vitest runs as a test. */
const TEST = /\.test\.[cm]?[jt]sx?$/;

/** Folders of `test/` that hold no tests. */
const NON_TEST_FOLDERS = new Set(["utils", "fixtures"]);

/**
 * The rule, for a plugin's `rules`.
 *
 * @internal
 */
export const rule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Every file in a package's test/ folder is a test or a helper, and no test is in src/.",
    },
    messages: {
      inSrc:
        "{{file}} is a test in src/, which holds only what the package is built from: move it to the package's test/ folder, as <module>.test.ts.",
      neither:
        "{{file}} is neither a test nor a helper, so Vitest never runs it: name a test <module>.test.ts, or move a helper into test/utils/ and data into test/fixtures/.",
    },
  },
  createOnce(context) {
    return {
      Program(node) {
        const owner = Packages.ownerOf(path.dirname(context.filename));
        if (owner === undefined) return;
        const segments = Packages.segmentsIn(owner, context.filename);
        const file = segments.join("/");
        const [folder, inTest] = segments;
        if (folder === "src" && Packages.isTest(file)) {
          return context.report({ node, messageId: "inSrc", data: { file } });
        }
        if (folder !== "test" || inTest === undefined) return;
        if (NON_TEST_FOLDERS.has(inTest) || TEST.test(file)) return;
        context.report({ node, messageId: "neither", data: { file } });
      },
    };
  },
});
