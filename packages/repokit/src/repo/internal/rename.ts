/**
 * Which files `pkg make-public` rewrites a package's name in, of those git keeps, and how.
 */

const EXTENSIONS = [".ts", ".tsx", ".json"];

/**
 * Whether the rename reads `file`: TypeScript or JSON, a `package.json` included.
 *
 * @internal
 */
export const reads = (file: string) => EXTENSIONS.some((extension) => file.endsWith(extension));

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");

/**
 * `text` with the name `from` changed to `to`.
 *
 * Not followed by a name character, so renaming @repo/foo leaves @repo/foo-extra alone.
 *
 * @internal
 */
export const inText = ({
  text,
  from,
  to,
}: {
  readonly text: string;
  readonly from: string;
  readonly to: string;
}) => text.replace(new RegExp(`${escapeRegExp(from)}(?![\\w-])`, "g"), to);
