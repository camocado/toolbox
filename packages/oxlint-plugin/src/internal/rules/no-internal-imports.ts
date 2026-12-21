/**
 * The `no-internal-imports` rule: a file in a package's `test/` folder, a test
 * or a helper, imports none of its package's internal modules as `#src/<path>`.
 *
 * A test drives its package through the seam a person or a caller uses: a
 * Library's public modules, a CLI's commands. One that reaches into `src/`
 * breaks when the internals change and nothing anyone sees has, and tends to
 * repeat a case a test at the seam already covers. Where a test does need an
 * internal module, such as a decoder's table of inputs, or a CLI's commands,
 * which it exports none of, the file says why in oxlint's disable comment for
 * this rule, file-level or next-line, with its reason after `--`.
 *
 * The `test/` folder is the package's own, beside its `package.json`, as for
 * `test-files`.
 */
import * as path from "node:path";
import { defineRule } from "vite-plus/lint/plugins";
import * as Packages from "../packages.ts";
import * as Specifiers from "../specifiers.ts";

/** A specifier that leads into the package's own `src/`. */
const INTERNAL = /^#src\//;

/**
 * The rule, for a plugin's `rules`.
 *
 * @internal
 */
export const rule = defineRule({
  meta: {
    type: "problem",
    docs: { description: "A package's tests import none of its internal modules as #src/." },
    messages: {
      internal:
        "'{{specifier}}' reaches into src/: test a Library through its public modules and a CLI through its commands (ai-docs/TESTING.md). Where a test needs an internal module, say why: /* oxlint-disable camocado/no-internal-imports -- <reason> */",
    },
  },
  createOnce(context) {
    let inTest = false;
    return Specifiers.everySpecifier({
      onFile: () => {
        const owner = Packages.ownerOf(path.dirname(context.filename));
        inTest =
          owner !== undefined &&
          path.relative(owner, context.filename).split(path.sep)[0] === "test";
      },
      check: (specifier, node) => {
        if (inTest && INTERNAL.test(specifier)) {
          context.report({ node, messageId: "internal", data: { specifier } });
        }
      },
    });
  },
});
