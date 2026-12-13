import type { Path } from "effect";

/**
 * A fragment's absolute path. Fragments ship inside this package, beside `src/`
 * and `dist/`, wherever it runs from.
 *
 * @internal
 */
export const fragmentPath = (path: Pick<Path.Path, "resolve">, name: string) =>
  path.resolve(import.meta.dirname, "../../fragments", name);
