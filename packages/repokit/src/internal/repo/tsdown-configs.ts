/**
 * The tsdown configs every public package builds with: its own one-line
 * `tsdown.config.ts`, which builds it as its kind, and the Repo's shared
 * `tsdown.shared.ts`, both written from repokit's build templates.
 */
import type * as Packages from "./packages.ts";

/**
 * The folder in repokit's templates that its build templates are in.
 *
 * @internal
 */
export const TEMPLATES = "build";

/**
 * A public package's own tsdown config, and its build template.
 *
 * @internal
 */
export const PACKAGE_CONFIG = "tsdown.config.ts";

/**
 * The Repo's shared tsdown config, at its root, and its build template.
 *
 * @internal
 */
export const SHARED_CONFIG = "tsdown.shared.ts";

/**
 * How the template of a package's tsdown config imports the shared one: from
 * where it sits in this Repo, `packages/repokit/templates/build`, so the
 * template type-checks in place. Its copy is repointed for its own depth.
 */
const TEMPLATE_SHARED_IMPORT = `"../../../../${SHARED_CONFIG}"`;

/**
 * The call in the template of a package's tsdown config: it builds a CLI,
 * since the template must name a real kind to type-check in place, and its
 * copy names the package's own.
 */
const TEMPLATE_BUILD = 'build("cli")';

/**
 * The text of a package's tsdown config, building a package of `kind` and
 * importing the shared config by `sharedImport`: the path from the package to
 * it, with `/`.
 *
 * @internal
 */
export const packageConfigText = (options: {
  readonly template: string;
  readonly kind: Packages.Kind;
  readonly sharedImport: string;
}) =>
  options.template
    .replace(TEMPLATE_SHARED_IMPORT, JSON.stringify(options.sharedImport))
    .replace(TEMPLATE_BUILD, `build(${JSON.stringify(options.kind)})`);
