/**
 * The `tagged-errors` rule: a `Schema.TaggedError` in a package's `src/`
 * takes the form Effect's own library modules give theirs, as
 * `effect/src/cli/CliError.ts` does: `` `${TypeId}/<Tag>` `` as its
 * identifier, and `readonly [TypeId] = TypeId`, its module's type ID.
 *
 * The type ID is what tells an error apart from another with the same tag
 * and fields, such as two packages' `UnknownPackage`: a plain object can't
 * pass for an error, whose type holds `YieldableError`'s members. So errors
 * take no brand type argument, and `tsconfig.effect.json` leaves them out of
 * the classes `effecttsgo/schema-class-missing-brand` asks one of. Data
 * classes keep it. A test's errors are its own.
 */
import { defineRule, type ESTree } from "vite-plus/lint/plugins";
import { moduleAt } from "../modules.ts";

const REFERENCE = "node_modules/effect/src/cli/CliError.ts";

/** The `Schema.TaggedError<…>(identifier)` call a class extends, and the tag it is given. */
const taggedErrorOf = (superClass: ESTree.Node | null) => {
  if (superClass?.type !== "CallExpression") return undefined;
  const inner = superClass.callee;
  if (inner.type !== "CallExpression") return undefined;
  const callee = inner.callee;
  if (
    callee.type !== "MemberExpression" ||
    callee.object.type !== "Identifier" ||
    callee.object.name !== "Schema" ||
    callee.property.type !== "Identifier" ||
    callee.property.name !== "TaggedError"
  ) {
    return undefined;
  }
  const [tag] = superClass.arguments;
  return {
    call: inner,
    tag: tag?.type === "Literal" && typeof tag.value === "string" ? tag.value : undefined,
  };
};

/** Whether `node` is `` `${TypeId}/<tag>` ``. */
const isIdentifier = (node: ESTree.Node | undefined, tag: string) =>
  node?.type === "TemplateLiteral" &&
  node.expressions.length === 1 &&
  node.expressions[0]?.type === "Identifier" &&
  node.expressions[0].name === "TypeId" &&
  node.quasis[0]?.value.cooked === "" &&
  node.quasis[1]?.value.cooked === `/${tag}`;

/** Whether a class body holds `readonly [TypeId] = TypeId`. */
const hasTypeIdProperty = (body: ESTree.ClassBody) =>
  body.body.some(
    (member) =>
      member.type === "PropertyDefinition" &&
      member.computed &&
      member.key.type === "Identifier" &&
      member.key.name === "TypeId" &&
      member.value?.type === "Identifier" &&
      member.value.name === "TypeId",
  );

/**
 * The rule, for a plugin's `rules`.
 *
 * @internal
 */
export const rule = defineRule({
  meta: {
    type: "suggestion",
    docs: {
      description: "A Schema.TaggedError takes the form Effect's own library modules give theirs.",
    },
    messages: {
      identifier: `{{tag}} passes \`\${TypeId}/{{tag}}\` as its identifier, as in ${REFERENCE}.`,
      property: `{{tag}} carries \`readonly [TypeId] = TypeId\`, as in ${REFERENCE}.`,
    },
  },
  createOnce(context) {
    let inSrc = false;
    const check = (node: ESTree.Class) => {
      const error = taggedErrorOf(node.superClass);
      if (error === undefined) return;
      const { tag } = error;
      if (!inSrc || tag === undefined) return;
      if (!isIdentifier(error.call.arguments[0], tag)) {
        context.report({ node: error.call, messageId: "identifier", data: { tag } });
      }
      if (!hasTypeIdProperty(node.body)) {
        context.report({ node: node.body, messageId: "property", data: { tag } });
      }
    };
    return {
      Program() {
        inSrc = moduleAt(context.filename) !== undefined;
      },
      ClassDeclaration: check,
      ClassExpression: check,
    };
  },
});
