/**
 * The `no-relative-src-imports` rule: a file in a package's `test/` folder, a
 * test or a helper, imports its package's `src/` as `#src/<path>`, never by a
 * relative path.
 *
 * `#src/*` is the entry in the package's `imports` that leads to its `src/`.
 * The path is the same from any folder of `test/`, and is easy to search for.
 *
 * A Library's public modules are left to `library-imports-by-name`, whose
 * advice fits them: the package's name comes before either path. Whether a test should import an internal
 * module at all is left to `no-internal-imports`, so a comment that turns that
 * rule off doesn't excuse the path. A file that isn't `.ts` is left alone,
 * since `#src/*` leads only to those, and one in another package is left to
 * `no-relative-package-imports`.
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
    docs: { description: "A test imports its package's src/ as #src/, not by a relative path." },
    messages: {
      relative: "'{{specifier}}' is a relative path into src/: a test imports it as '{{subpath}}'.",
    },
  },
  createOnce(context) {
    let owner: string | undefined;
    return Specifiers.everySpecifier({
      onFile: () => {
        owner = Packages.testOwnerOf(context.filename);
      },
      check: (specifier, node) => {
        if (owner === undefined || !Specifiers.isRelative(specifier)) return;
        const module = Specifiers.srcModuleOf({ owner, filename: context.filename, specifier });
        const subpath = module === undefined ? undefined : Specifiers.subpathOf(module);
        if (subpath === undefined) return;
        const kind = Packages.listingOf(owner)?.kind;
        if (kind === undefined || (kind === "library" && !Specifiers.isInternal(subpath))) return;
        context.report({
          node: Specifiers.importOf(node),
          messageId: "relative",
          data: { specifier, subpath },
        });
      },
    });
  },
});
