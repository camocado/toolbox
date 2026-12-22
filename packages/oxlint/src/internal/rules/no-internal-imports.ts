/**
 * The `no-internal-imports` rule: a file in a package's `test/` folder, a test
 * or a helper, imports none of its package's `internal/` modules, and none of
 * a Library's public modules as `#src/<path>`.
 *
 * A test drives its package through the seam a person or a caller uses. One
 * that reaches into an `internal/` folder, the root's or a source folder's, breaks
 * when the internals change and nothing anyone sees has, and tends to repeat a
 * case a test at the seam already covers. A Library's public modules are
 * imported by the package's name, so that its `exports` hold for its tests
 * too. A package that exports no modules, such as a CLI, has no name to import
 * them by, so its tests import them as `#src/<Module>`.
 *
 * Where a test does need an internal module, such as a decoder's table of
 * inputs, the file says why in oxlint's disable comment for this rule,
 * file-level or next-line, with its reason after `--`.
 *
 * The `test/` folder is the package's own, beside its `package.json`, as for
 * `test-files`.
 */
import * as path from "node:path";
import { defineRule } from "vite-plus/lint/plugins";
import * as Packages from "../packages.ts";
import * as Specifiers from "../specifiers.ts";

/** A specifier that leads into the package's own `src/`. */
const SRC = /^#src\//;

/** One that leads into an `internal/` folder there, the root's or a source folder's. */
const INTERNAL = /^#src\/(?:.+\/)?internal\//;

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
        "A package's tests import no internal/ module, nor a Library's public modules as #src/.",
    },
    messages: {
      internal:
        "'{{specifier}}' is an internal module: test a Library through its public modules and a CLI through its commands (node_modules/@camocado/oxlint/ai-docs/RULES.md). Where a test needs it, say why: /* oxlint-disable camocado/no-internal-imports -- <reason> */",
      publicModule:
        "'{{specifier}}' reaches into src/: import a Library's public modules by the package's name, as its consumers do (node_modules/@camocado/oxlint/ai-docs/RULES.md). Where a test needs a module it doesn't export, say why: /* oxlint-disable camocado/no-internal-imports -- <reason> */",
    },
  },
  createOnce(context) {
    let inTest = false;
    let exportsModules = false;
    return Specifiers.everySpecifier({
      onFile: () => {
        const owner = Packages.ownerOf(path.dirname(context.filename));
        inTest = owner !== undefined && Packages.segmentsIn(owner, context.filename)[0] === "test";
        exportsModules = owner !== undefined && Packages.listingOf(owner).exportsModules;
      },
      check: (specifier, node) => {
        if (!inTest) return;
        if (INTERNAL.test(specifier)) {
          context.report({ node, messageId: "internal", data: { specifier } });
        } else if (exportsModules && SRC.test(specifier)) {
          context.report({ node, messageId: "publicModule", data: { specifier } });
        }
      },
    });
  },
});
