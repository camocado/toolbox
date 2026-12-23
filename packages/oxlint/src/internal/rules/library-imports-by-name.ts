/**
 * The `library-imports-by-name` rule: a file in a Library's `test/` folder, a
 * test or a helper, imports the Library's public modules by the package's
 * name, never as `#src/<path>` or by a relative path into `src/`.
 *
 * Its consumers import them by name, so its `exports` hold for its tests too:
 * a module they don't open fails a test before it fails a consumer.
 *
 * An internal module has no such name, and nor does any module of a package
 * that exports none, such as a CLI. How a test writes the path to one is left
 * to `no-relative-src-imports`.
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
    docs: {
      description: "A Library's tests import its public modules by the package's name.",
    },
    messages: {
      byName:
        "'{{specifier}}' reaches past the package's exports: import a Library's public modules by its name, {{name}}, as its consumers do. Where a test needs one it doesn't export, import it as #src/<path>, turn this rule off for the import, and say why.",
    },
  },
  createOnce(context) {
    let library: { readonly owner: string; readonly name: string } | undefined;
    return Specifiers.everySpecifier({
      onFile: () => {
        const owner = Packages.testOwnerOf(context.filename);
        const listing = owner === undefined ? undefined : Packages.listingOf(owner);
        library =
          owner !== undefined && listing?.kind === "library" && listing.name !== undefined
            ? { owner, name: listing.name }
            : undefined;
      },
      check: (specifier, node) => {
        if (library === undefined) return;
        const { owner, name } = library;
        const module = Specifiers.srcModuleOf({ owner, filename: context.filename, specifier });
        if (module === undefined || Specifiers.isInternal(module)) return;
        context.report({
          node: Specifiers.importOf(node),
          messageId: "byName",
          data: { specifier, name },
        });
      },
    });
  },
});
