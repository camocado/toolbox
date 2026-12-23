/**
 * The `no-private-imports` rule: a public package's `src/` imports no private
 * package, unless the package is a CLI.
 *
 * A public Library ships its modules as the compiler emits them, not as a
 * bundle, so every import in its `src/` still names its package once
 * installed, types included: an `import type` the `.js` drops can stay in the
 * `.d.ts`. Inside the Repo, pnpm links a private package to its source and
 * the import works; installed from npm, the private package isn't there to
 * resolve. The rule reports each import of a package with `"private": true`,
 * whichever field lists it. A CLI ships as one bundle with every dependency
 * inside, private packages too, so it may import them.
 *
 * A private package is found only once `pnpm install` has linked it in the
 * importer's `node_modules`. Before that the rule is silent about a package
 * the importer lists; CI installs first, so it still reports the import there.
 * A package the importer doesn't list is never linked, and
 * `no-extraneous-dependencies` reports it unlisted.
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
    docs: {
      description: "The src/ of a public package that isn't a CLI imports no private package.",
    },
    messages: {
      private:
        "imports private package {{name}}, which consumers of {{importer}} can't install; make {{name}} public, or move the code into {{importer}}.",
    },
  },
  createOnce(context) {
    let importer: { readonly owner: string; readonly name: string } | undefined;
    return Specifiers.everySpecifier({
      onFile: () => {
        const owner = Packages.ownerOf(path.dirname(context.filename));
        const listing = owner === undefined ? undefined : Packages.listingOf(owner);
        importer =
          owner !== undefined &&
          listing?.name !== undefined &&
          Packages.importsMustInstall({ owner, listing, filename: context.filename })
            ? { owner, name: listing.name }
            : undefined;
      },
      check: (specifier, node) => {
        const name = Specifiers.packageNameOf(specifier);
        if (importer === undefined || name === undefined) return;
        if (Packages.linksPrivate({ owner: importer.owner, name })) {
          context.report({ node, messageId: "private", data: { name, importer: importer.name } });
        }
      },
    });
  },
});
