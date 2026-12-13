import type { Path } from "effect";

/**
 * A fragment's absolute path. Fragments ship inside this package, beside `src/`
 * and `dist/`, wherever it runs from.
 *
 * @internal
 */
export const fragmentPath = (options: {
  readonly path: Pick<Path.Path, "resolve">;
  /** Its file name, such as `tsconfig.build.json`. */
  readonly name: string;
}) => options.path.resolve(import.meta.dirname, "../../../fragments", options.name);
