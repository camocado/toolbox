import type { ESTree } from "vite-plus/lint/plugins";

/**
 * The string `node` is written as: a string literal, or a template literal
 * with no `${}` in it, `as const` or not. `undefined` when it is anything
 * else.
 *
 * @internal
 */
export const stringOf = (node: ESTree.Node | null | undefined): string | undefined => {
  if (node?.type === "TSAsExpression") return stringOf(node.expression);
  if (node?.type === "TemplateLiteral" && node.expressions.length === 0) {
    return node.quasis[0]?.value.cooked ?? undefined;
  }
  return node?.type === "Literal" && typeof node.value === "string" ? node.value : undefined;
};
