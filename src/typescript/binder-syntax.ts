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

/**
 * Argument count at which the syntax predicates take the node first instead of returning a curried
 * function.
 * @hime5 vite-plus-adopt.binder-syntax.data-first-arity
 */
const DATA_FIRST_ARITY = 2;

/** Member access by dot or by brackets, the shapes the binder reads as property names. */
export type AccessExpression = PropertyAccessExpression | ElementAccessExpression;

/**
 * Literal whose text can name a property: a string, a template without substitutions, or a number.
 */
export type LiteralLike = StringLiteral | NoSubstitutionTemplateLiteral | NumericLiteral;

/**
 * Count of arguments a CommonJS require call must have to be treated as a module import.
 * @hime5 vite-plus-adopt.binder-syntax.require-arguments
 */
const REQUIRE_ARGUMENTS = 1;

/**
 * Count of arguments an Object.defineProperty call must have to declare an export.
 * @hime5 vite-plus-adopt.binder-syntax.define-property-arguments
 */
const DEFINE_PROPERTY_ARGUMENTS = 3;

/**
 * Source text of the numeric literal in void 0, the idiom for undefined.
 * @hime5 vite-plus-adopt.binder-syntax.zero-text
 */
const ZERO_TEXT = "0";

/** Tells whether a node is a string, plain template or numeric literal that can name a property. */
export const isStringOrNumericLiteralLike = (node: Node): node is LiteralLike =>
  isStringLiteralLikeNode(node) || isNumericLiteral(node);

/** Tells whether a node is a dot or bracket member access. */
export const isAccessExpression = (node: Node): node is AccessExpression =>
  isPropertyAccessExpression(node) || isElementAccessExpression(node);

/** Walks down a chain of member accesses to the expression it starts from. */
export const leftmostRoot = (node: Node): Node => {
  let current = node;
  while (isAccessExpression(current)) {
    current = current.expression;
  }
  return current;
};

/** Tells whether a node is the keyword referring to the current object. */
export const isThisKeyword = (node: Node): boolean => node.kind === SyntaxKind.ThisKeyword;

/** Unwraps any number of enclosing parentheses around an expression. */
export const skipParentheses = (node: Node): Node => {
  let current = node;
  while (isParenthesizedExpression(current)) {
    current = current.expression;
  }
  return current;
};

/** Tells whether an expression is an identifier or a dotted chain of identifiers. */
const isEntityNameExpression = (node: Node): boolean =>
  isIdentifier(node) ||
  (isPropertyAccessExpression(node) &&
    isIdentifier(node.name) &&
    isEntityNameExpression(node.expression));

/** Tells whether a bracket access uses a literal key, so its property name is known statically. */
const isLiteralLikeElementAccess = (node: Node): node is ElementAccessExpression =>
  isElementAccessExpression(node) && isStringOrNumericLiteralLike(node.argumentExpression);

/**
 * Options for deciding whether an access can be bound as a declaration: whether the leading this is
 * rejected and whether bare entity names are accepted.
 */
export interface BindableStaticRules {
  readonly excludeThisKeyword: boolean;
  readonly allowEntityName: boolean;
}

/**
 * Rules for the outermost access of an assignment, which accepts a leading this and requires a
 * member access.
 * @hime5 vite-plus-adopt.binder-syntax.static-access-rules
 */
export const STATIC_ACCESS: BindableStaticRules = {
  excludeThisKeyword: false,
  allowEntityName: false,
};

/**
 * Rules for the owner of an access, which accepts plain entity names and rejects this.
 * @hime5 vite-plus-adopt.binder-syntax.static-name-rules
 */
export const STATIC_NAME: BindableStaticRules = { excludeThisKeyword: true, allowEntityName: true };

/** Accepts an identifier chain when the rules allow entity names. */
const isAllowedEntityName = (node: Node, rules: BindableStaticRules): boolean =>
  rules.allowEntityName && isEntityNameExpression(node);

/** Tells whether an access has a name known at compile time, by dot or literal key. */
const isStaticAccess = (node: Node): node is AccessExpression =>
  isPropertyAccessExpression(node) || isLiteralLikeElementAccess(node);

/** Tells whether an access's name is a plain identifier, as opposed to a private name. */
const hasStaticName = (node: AccessExpression): boolean =>
  !isPropertyAccessExpression(node) || isIdentifier(node.name);

/** Accepts the this keyword as an owner when the rules do not exclude it. */
const isAllowedThis = (node: Node, rules: BindableStaticRules): boolean =>
  !rules.excludeThisKeyword && isThisKeyword(node);

/** Tells whether the object an access reads from can itself be bound statically. */
const hasBindableOwner = (
  node: AccessExpression,
  rules: BindableStaticRules,
  isBindable: (owner: Node, ownerRules: BindableStaticRules) => boolean,
): boolean =>
  isAllowedThis(node.expression, rules) ||
  (hasStaticName(node) && isBindable(node.expression, STATIC_NAME));

/**
 * Tells whether an expression is a statically named access chain that the binder can turn into a
 * declared symbol, as TypeScript does for JavaScript assignments.
 */
export const isBindableStatic: {
  (rules: BindableStaticRules): (node: Node) => boolean;
  (node: Node, rules: BindableStaticRules): boolean;
} = Fn.dual(
  DATA_FIRST_ARITY,
  (node: Node, rules: BindableStaticRules): boolean =>
    isAllowedEntityName(node, rules) ||
    (isStaticAccess(node) && hasBindableOwner(node, rules, isBindableStatic)),
);

/** Gives the text of an identifier or literal, or nothing for other nodes. */
export const nameText = (node: Node): Option.Option<string> => {
  if (isIdentifier(node) || isStringOrNumericLiteralLike(node)) {
    return Option.some(node.text);
  }
  return Option.none();
};

/** Gives the escaped property name an access reads, from its identifier or literal key. */
export const getElementOrPropertyAccessName = (node: AccessExpression): Option.Option<string> => {
  if (isPropertyAccessExpression(node)) {
    return nameText(node.name).pipe(Option.map(escapeLeadingUnderscores));
  }
  return Option.liftPredicate(
    skipParentheses(node.argumentExpression),
    isStringOrNumericLiteralLike,
  ).pipe(Option.map((literal) => escapeLeadingUnderscores(literal.text)));
};

/** Tells whether a node is an identifier with the given text. */
export const isNamedIdentifier: {
  (name: string): (node: Node) => node is Identifier;
  (node: Node, name: string): node is Identifier;
} = Fn.dual(
  DATA_FIRST_ARITY,
  (node: Node, name: string): node is Identifier => isIdentifier(node) && node.text === name,
);

/** Tells whether a node is the CommonJS exports identifier. */
export const isExportsIdentifier = (node: Node): boolean =>
  isIdentifier(node) && node.text === "exports";

/** Tells whether a node reads module.exports, by dot or bracket. */
export const isModuleExportsAccessExpression = (node: Node): boolean =>
  (isPropertyAccessExpression(node) || isLiteralLikeElementAccess(node)) &&
  isNamedIdentifier(node.expression, "module") &&
  Option.contains(getElementOrPropertyAccessName(node), "exports");

/**
 * Tells whether a call has exactly one argument, and a string literal one when that is required.
 */
const hasRequireArgument = (node: CallExpression, requireStringLiteral: boolean): boolean => {
  const [argument] = node.arguments;
  return (
    node.arguments.length === REQUIRE_ARGUMENTS &&
    (!requireStringLiteral ||
      Option.fromNullishOr(argument).pipe(Option.exists((value) => isStringLiteralLikeNode(value))))
  );
};

/** Tells whether a node is a CommonJS require call with a single argument. */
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

/** Tells whether a node is a plain assignment with the equals operator. */
export const isAssignmentExpression = (node: Node): node is BinaryExpression =>
  isBinaryExpression(node) && node.operatorToken.kind === SyntaxKind.EqualsToken;

/** Follows a chain of assignments to the value finally assigned. */
export const getRightMostAssignedExpression = (node: Node): Node => {
  let current = node;
  while (isAssignmentExpression(current)) {
    current = current.right;
  }
  return current;
};

/** Tells whether a node is void 0, the idiom for undefined. */
export const isVoidZero = (node: Node): boolean =>
  isVoidExpression(node) && isNumericLiteral(node.expression) && node.expression.text === ZERO_TEXT;

/** Tells whether a node is a number preceded by a plus or minus sign. */
const isSignedNumericLiteral = (node: Node): boolean =>
  isPrefixUnaryExpression(node) &&
  (node.operator === SyntaxKind.PlusToken || node.operator === SyntaxKind.MinusToken) &&
  isNumericLiteral(node.operand);

/** Tells whether a bracket access uses a key computed at runtime rather than a literal. */
export const isDynamicElementAccess = (node: Node): boolean => {
  if (!isElementAccessExpression(node)) {
    return false;
  }
  const argument = skipParentheses(node.argumentExpression);
  return !isStringOrNumericLiteralLike(argument) && !isSignedNumericLiteral(argument);
};

/** Tells whether a callee is Object.defineProperty. */
const isObjectDefinePropertyCallee = (node: Node): boolean =>
  isPropertyAccessExpression(node) &&
  isNamedIdentifier(node.expression, "Object") &&
  isNamedIdentifier(node.name, "defineProperty");

/**
 * Tells whether a call is Object.defineProperty on a statically named target with a literal key,
 * which declares a property the binder records.
 */
export const isBindableObjectDefinePropertyCall = (node: CallExpression): boolean => {
  const [target, property] = node.arguments;
  return (
    node.arguments.length === DEFINE_PROPERTY_ARGUMENTS &&
    isObjectDefinePropertyCallee(node.expression) &&
    Option.exists(Option.fromNullishOr(property), isStringOrNumericLiteralLike) &&
    Option.exists(Option.fromNullishOr(target), (value) => isBindableStatic(value, STATIC_NAME))
  );
};

/**
 * Tells whether an expression can be the target of an export alias: an entity name or a class
 * expression.
 */
export const isAliasableExpression = (node: Node): boolean =>
  isEntityNameExpression(node) || node.kind === SyntaxKind.ClassExpression;
