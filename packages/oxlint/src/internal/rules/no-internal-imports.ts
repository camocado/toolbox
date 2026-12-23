/**
 * The `no-internal-imports` rule: a file in a package's `test/` folder, a test
 * or a helper, imports no module in an `internal/` folder, unless it says why.
 *
 * A test drives its package through the seam a person or a caller uses. One
 * that reaches into an `internal/` folder breaks when the internals change and
 * nothing anyone sees has, and tends to repeat a case a test at the seam
 * already covers.
 *
 * Any specifier with an `internal/` folder in it is reported, `#src/<path>`,
 * relative or another package's. Whether it is the right way to write the path
 * is left to `no-relative-src-imports`.
 *
 * Some internal modules are worth testing directly, such as a decoder over a
 * table of inputs. The message lists what must hold, and the import carries
 * the reason in a disable comment of its own: `disable-reasons` reports one for
 * the whole file, which would also excuse the imports added to it later. The
 * report is on the whole statement, since a next-line comment covers only what
 * starts on the next line.
 *
 * The `test/` folder is the package's own, beside its `package.json`, as for
 * `test-files`.
 */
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
    docs: { description: "A package's tests import no internal/ module without saying why." },
    messages: {
      internal: [
        "'{{specifier}}' is an internal module. Test what it does through a Library's public modules, or a CLI's commands. Import it only if all of these hold:",
        "- It has a contract of its own, such as a parser's or a path helper's.",
        "- It has many cases, and reaching them through the public API is slow or impractical.",
        "- No test at the public API already covers them.",
        "That it is easier, or not exported, is no reason. If they all hold, put this above the import:",
        "// oxlint-disable-next-line camocado/no-internal-imports -- <the contract, and why the public API can't reach its cases>",
      ].join("\n"),
    },
  },
  createOnce(context) {
    let inTest = false;
    return Specifiers.everySpecifier({
      onFile: () => {
        inTest = Packages.testOwnerOf(context.filename) !== undefined;
      },
      check: (specifier, node) => {
        if (inTest && Specifiers.isInternal(specifier)) {
          context.report({
            node: node.parent ?? node,
            messageId: "internal",
            data: { specifier },
          });
        }
      },
    });
  },
});
