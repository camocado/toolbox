/**
 * The `test-files` rule: every file in a package's `test/` folder is a test
 * or a helper, so none goes unrun, and each is where its kind goes.
 *
 * Vitest runs only files named `*.test.ts` or `*.spec.ts`, so a test named
 * otherwise passes by never running. It runs them in every folder, so a test
 * may be in any folder of `test/` but `utils/`, which holds only helpers. Data
 * a test reads, whatever it is, is in `test/fixtures/`: a fake package there
 * may hold tests of its own, which a Repo's Vitest config excludes. A
 * declaration file, such as `env.d.ts`, has nothing to run, so it may be
 * anywhere. The rule reports any other file, and a test in `test/utils/`.
 *
 * The `test/` folder is the package's own, beside its `package.json`, so a
 * folder named `test` above the package, or inside its `src/`, is not one.
 */
import * as path from "node:path";
import { defineRule } from "vite-plus/lint/plugins";
import * as Packages from "../packages.ts";

/** A file of types alone. */
const DECLARATION = /\.d\.[cm]?ts$/;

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
        "Every file in a package's test/ folder is a test or a helper, where its kind goes.",
    },
    messages: {
      neither:
        "{{file}} is neither a test nor a helper, so Vitest never runs it: name a test <module>.test.ts, or move a helper into test/utils/ and data into test/fixtures/.",
      inUtils:
        "{{file}} is a test in test/utils/, which holds only helpers: move it to another folder of test/.",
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
        if (folder !== "test" || inTest === undefined) return;
        if (inTest === "fixtures" || DECLARATION.test(file)) return;
        const inUtils = inTest === "utils";
        // A test belongs anywhere but utils/, and any other file only there.
        if (Packages.isTest(file) !== inUtils) return;
        context.report({ node, messageId: inUtils ? "inUtils" : "neither", data: { file } });
      },
    };
  },
});
