import { Option, Function as Fn } from "effect";
import { SyntaxKind } from "tsrs/ast";
import type {
  BinaryExpression,
  CallExpression,
  ElementAccessExpression,
  Identifier,
  NoSubstitutionTemplateLiteral,
  Node,
  NumericLiteral,
  PropertyAccessExpression,
  StringLiteral,
} from "tsrs/ast";
import {
  isBinaryExpression,
  isCallExpression,
  isElementAccessExpression,
  isIdentifier,
  isNumericLiteral,
  isParenthesizedExpression,
  isPrefixUnaryExpression,
  isPropertyAccessExpression,
  isStringLiteralLikeNode,
  isVoidExpression,
} from "tsrs/ast/is";

import { escapeLeadingUnderscores } from "./binder-symbols.ts";

/** @hime5 vite-plus-adopt.binder-syntax.data-first-arity Argument count at which the syntax predicates take the node first instead of returning a curried function. */
const DATA_FIRST_ARITY = 2;

export type AccessExpression = PropertyAccessExpression | ElementAccessExpression;

export type LiteralLike = StringLiteral | NoSubstitutionTemplateLiteral | NumericLiteral;

/** @hime5 vite-plus-adopt.binder-syntax.require-arguments Count of arguments a CommonJS require call must have to be treated as a module import. */
const REQUIRE_ARGUMENTS = 1;

/** @hime5 vite-plus-adopt.binder-syntax.define-property-arguments Count of arguments an Object.defineProperty call must have to declare an export. */
const DEFINE_PROPERTY_ARGUMENTS = 3;

/** @hime5 vite-plus-adopt.binder-syntax.zero-text Source text of the numeric literal in void 0, the idiom for undefined. */
const ZERO_TEXT = "0";

export const isStringOrNumericLiteralLike = (node: Node): node is LiteralLike =>
  isStringLiteralLikeNode(node) || isNumericLiteral(node);

export const isAccessExpression = (node: Node): node is AccessExpression =>
  isPropertyAccessExpression(node) || isElementAccessExpression(node);

export const leftmostRoot = (node: Node): Node => {
  let current = node;
  while (isAccessExpression(current)) {
    current = current.expression;
  }
  return current;
};

export const isThisKeyword = (node: Node): boolean => node.kind === SyntaxKind.ThisKeyword;

export const skipParentheses = (node: Node): Node => {
  let current = node;
  while (isParenthesizedExpression(current)) {
    current = current.expression;
  }
  return current;
};

const isEntityNameExpression = (node: Node): boolean =>
  isIdentifier(node) ||
  (isPropertyAccessExpression(node) &&
    isIdentifier(node.name) &&
    isEntityNameExpression(node.expression));

const isLiteralLikeElementAccess = (node: Node): node is ElementAccessExpression =>
  isElementAccessExpression(node) && isStringOrNumericLiteralLike(node.argumentExpression);

export interface BindableStaticRules {
  readonly excludeThisKeyword: boolean;
  readonly allowEntityName: boolean;
}

/** @hime5 vite-plus-adopt.binder-syntax.static-access-rules Rules for the outermost access of an assignment, which accepts a leading this and requires a member access. */
export const STATIC_ACCESS: BindableStaticRules = {
  excludeThisKeyword: false,
  allowEntityName: false,
};

/** @hime5 vite-plus-adopt.binder-syntax.static-name-rules Rules for the owner of an access, which accepts plain entity names and rejects this. */
export const STATIC_NAME: BindableStaticRules = { excludeThisKeyword: true, allowEntityName: true };

const isAllowedEntityName = (node: Node, rules: BindableStaticRules): boolean =>
  rules.allowEntityName && isEntityNameExpression(node);

const isStaticAccess = (node: Node): node is AccessExpression =>
  isPropertyAccessExpression(node) || isLiteralLikeElementAccess(node);

const hasStaticName = (node: AccessExpression): boolean =>
  !isPropertyAccessExpression(node) || isIdentifier(node.name);

const isAllowedThis = (node: Node, rules: BindableStaticRules): boolean =>
  !rules.excludeThisKeyword && isThisKeyword(node);

const hasBindableOwner = (
  node: AccessExpression,
  rules: BindableStaticRules,
  isBindable: (owner: Node, ownerRules: BindableStaticRules) => boolean,
): boolean =>
  isAllowedThis(node.expression, rules) ||
  (hasStaticName(node) && isBindable(node.expression, STATIC_NAME));

export const isBindableStatic: {
  (rules: BindableStaticRules): (node: Node) => boolean;
  (node: Node, rules: BindableStaticRules): boolean;
} = Fn.dual(
  DATA_FIRST_ARITY,
  (node: Node, rules: BindableStaticRules): boolean =>
    isAllowedEntityName(node, rules) ||
    (isStaticAccess(node) && hasBindableOwner(node, rules, isBindableStatic)),
);

export const nameText = (node: Node): Option.Option<string> => {
  if (isIdentifier(node) || isStringOrNumericLiteralLike(node)) {
    return Option.some(node.text);
  }
  return Option.none();
};

export const getElementOrPropertyAccessName = (node: AccessExpression): Option.Option<string> => {
  if (isPropertyAccessExpression(node)) {
    return nameText(node.name).pipe(Option.map(escapeLeadingUnderscores));
  }
  return Option.liftPredicate(
    skipParentheses(node.argumentExpression),
    isStringOrNumericLiteralLike,
  ).pipe(Option.map((literal) => escapeLeadingUnderscores(literal.text)));
};

export const isNamedIdentifier: {
  (name: string): (node: Node) => node is Identifier;
  (node: Node, name: string): node is Identifier;
} = Fn.dual(
  DATA_FIRST_ARITY,
  (node: Node, name: string): node is Identifier => isIdentifier(node) && node.text === name,
);

export const isExportsIdentifier = (node: Node): boolean =>
  isIdentifier(node) && node.text === "exports";

export const isModuleExportsAccessExpression = (node: Node): boolean =>
  (isPropertyAccessExpression(node) || isLiteralLikeElementAccess(node)) &&
  isNamedIdentifier(node.expression, "module") &&
  Option.contains(getElementOrPropertyAccessName(node), "exports");

const hasRequireArgument = (node: CallExpression, requireStringLiteral: boolean): boolean => {
  const [argument] = node.arguments;
  return (
    node.arguments.length === REQUIRE_ARGUMENTS &&
    (!requireStringLiteral ||
      Option.fromNullishOr(argument).pipe(Option.exists((value) => isStringLiteralLikeNode(value))))
  );
};

export const isRequireCall: {
  (requireStringLiteral: boolean): (node: Node) => node is CallExpression;
  (node: Node, requireStringLiteral: boolean): node is CallExpression;
} = Fn.dual(
  DATA_FIRST_ARITY,
  (node: Node, requireStringLiteral: boolean): node is CallExpression =>
    isCallExpression(node) &&
    isNamedIdentifier(node.expression, "require") &&
    hasRequireArgument(node, requireStringLiteral),
);

export const isAssignmentExpression = (node: Node): node is BinaryExpression =>
  isBinaryExpression(node) && node.operatorToken.kind === SyntaxKind.EqualsToken;

export const getRightMostAssignedExpression = (node: Node): Node => {
  let current = node;
  while (isAssignmentExpression(current)) {
    current = current.right;
  }
  return current;
};

export const isVoidZero = (node: Node): boolean =>
  isVoidExpression(node) && isNumericLiteral(node.expression) && node.expression.text === ZERO_TEXT;

const isSignedNumericLiteral = (node: Node): boolean =>
  isPrefixUnaryExpression(node) &&
  (node.operator === SyntaxKind.PlusToken || node.operator === SyntaxKind.MinusToken) &&
  isNumericLiteral(node.operand);

export const isDynamicElementAccess = (node: Node): boolean => {
  if (!isElementAccessExpression(node)) {
    return false;
  }
  const argument = skipParentheses(node.argumentExpression);
  return !isStringOrNumericLiteralLike(argument) && !isSignedNumericLiteral(argument);
};

const isObjectDefinePropertyCallee = (node: Node): boolean =>
  isPropertyAccessExpression(node) &&
  isNamedIdentifier(node.expression, "Object") &&
  isNamedIdentifier(node.name, "defineProperty");

export const isBindableObjectDefinePropertyCall = (node: CallExpression): boolean => {
  const [target, property] = node.arguments;
  return (
    node.arguments.length === DEFINE_PROPERTY_ARGUMENTS &&
    isObjectDefinePropertyCallee(node.expression) &&
    Option.exists(Option.fromNullishOr(property), isStringOrNumericLiteralLike) &&
    Option.exists(Option.fromNullishOr(target), (value) => isBindableStatic(value, STATIC_NAME))
  );
};

export const isAliasableExpression = (node: Node): boolean =>
  isEntityNameExpression(node) || node.kind === SyntaxKind.ClassExpression;
