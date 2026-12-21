/**
 * The `type-id-identity` rule: a property under a type ID marks what a value
 * is, never data, as Effect's do.
 *
 * A type ID is a const named `TypeId` or `<Name>TypeId`. The property under
 * one holds that type ID itself, `typeof TypeId` or `TypeId` in a type, or a
 * variance struct of phantom type parameters, as in `effect/src/Chunk.ts`.
 * Anything else is data no one reads through the type ID, and in a public
 * type it makes whatever its type names public too.
 */
import { defineRule, type ESTree } from "vite-plus/lint/plugins";

const REFERENCE = "node_modules/effect/src/Cause.ts and Chunk.ts";

/** The type ID a computed key names, if it names one. */
const typeIdOf = (key: ESTree.Node, computed: boolean) =>
  computed && key.type === "Identifier" && /(?:^|[a-z])TypeId$/.test(key.name)
    ? key.name
    : undefined;

/** Whether `type` is `typeof id`, `id`, or a struct. */
const isIdentityType = (type: ESTree.Node | undefined, id: string) =>
  type === undefined ||
  type.type === "TSTypeLiteral" ||
  (type.type === "TSTypeQuery" &&
    type.exprName.type === "Identifier" &&
    type.exprName.name === id) ||
  (type.type === "TSTypeReference" &&
    type.typeName.type === "Identifier" &&
    type.typeName.name === id);

/** Whether `value` is `id`, or a struct. */
const isIdentityValue = (value: ESTree.Node | null | undefined, id: string) =>
  value === null ||
  value === undefined ||
  value.type === "ObjectExpression" ||
  (value.type === "Identifier" && value.name === id);

/**
 * The rule, for a plugin's `rules`.
 *
 * @internal
 */
export const rule = defineRule({
  meta: {
    type: "problem",
    docs: { description: "A property under a type ID marks what a value is, never data." },
    messages: {
      identity: `The property under {{id}} holds {{id}} itself, or a variance struct, never data, as in ${REFERENCE}.`,
    },
  },
  createOnce(context) {
    const report = (node: ESTree.Node, id: string) =>
      context.report({ node, messageId: "identity", data: { id } });
    return {
      TSPropertySignature(node) {
        const id = typeIdOf(node.key, node.computed);
        if (id !== undefined && !isIdentityType(node.typeAnnotation?.typeAnnotation, id)) {
          report(node, id);
        }
      },
      PropertyDefinition(node) {
        const id = typeIdOf(node.key, node.computed);
        if (id === undefined) return;
        if (
          !isIdentityValue(node.value, id) ||
          !isIdentityType(node.typeAnnotation?.typeAnnotation, id)
        ) {
          report(node, id);
        }
      },
      Property(node) {
        const id = typeIdOf(node.key, node.computed);
        if (id !== undefined && !isIdentityValue(node.value, id)) report(node, id);
      },
    };
  },
});
