export { hasSyntacticModifier } from "./binder-names.ts";
export { isFunctionLike } from "./binder-scopes.ts";
export { escapeLeadingUnderscores, unescapeLeadingUnderscores } from "./binder-symbols.ts";
export type { BoundSymbol } from "./binder-symbols.ts";
export {
  isAccessExpression,
  isStringOrNumericLiteralLike,
  skipParentheses,
} from "./binder-syntax.ts";
export type { AccessExpression } from "./binder-syntax.ts";
export { bindSourceFile, bindingOf } from "./binder.ts";
