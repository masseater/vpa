import { Option, Predicate, Function as Fn } from "effect";
import { ModifierFlags, SyntaxKind } from "tsrs/ast";
import type { BinaryExpression, CallExpression, ModuleDeclaration, Node } from "tsrs/ast";
import {
  isBinaryExpression,
  isBindingElement,
  isCallExpression,
  isExportAssignment,
  isExportDeclaration,
  isIdentifier,
  isModuleDeclaration,
  isPropertyAccessExpression,
  isStringLiteral,
  isVariableDeclaration,
  isVariableStatement,
} from "tsrs/ast/is";

import { AssignmentKind, getAssignmentDeclarationKind } from "./binder-assignment.ts";
import { escapeLeadingUnderscores } from "./binder-symbols.ts";
import {
  getElementOrPropertyAccessName,
  isAccessExpression,
  isStringOrNumericLiteralLike,
  nameText,
} from "./binder-syntax.ts";
import type { AccessExpression } from "./binder-syntax.ts";
import { EMPTY, hasFlag, withFlags } from "./flags.ts";

/**
 * Argument count that marks a call of a dual function as data first.
 * @hime5 vite-plus-adopt.binder-names.data-first-arity
 */
const DATA_FIRST_ARITY = 2;

/** Recognizes an unknown value as a syntax node by its numeric kind. */
export const isNodeValue = (value: unknown): value is Node =>
  Predicate.hasProperty(value, "kind") && Predicate.isNumber(value.kind);

/** Name node a declaration carries in its own name field, if it has one. */
const declaredName = (node: Node): Option.Option<Node> => {
  if ("name" in node && isNodeValue(node.name)) {
    return Option.some(node.name);
  }
  return Option.none();
};

/** Modifier bits written directly on a node, or none. */
const syntacticModifierFlags = (node: Node): number => {
  if ("modifierFlags" in node && Predicate.isNumber(node.modifierFlags)) {
    return node.modifierFlags;
  }
  return EMPTY;
};

/** Tells whether a modifier such as export or declare is written on a node itself. */
export const hasSyntacticModifier: {
  (flag: number): (node: Node) => boolean;
  (node: Node, flag: number): boolean;
} = Fn.dual(DATA_FIRST_ARITY, (node: Node, flag: number): boolean =>
  hasFlag(syntacticModifierFlags(node), flag),
);

/** Climbs out of destructuring patterns to the declaration that introduces a binding. */
export const declarationOfBinding = (node: Node): Node => {
  let current = node;
  while (isBindingElement(current)) {
    current = current.parent.parent;
  }
  return current;
};

/**
 * Modifier bits of a declaration together with those of its enclosing variable list and statement.
 */
const combinedModifierFlags = (node: Node): number => {
  const declaration = declarationOfBinding(node);
  const own = syntacticModifierFlags(declaration);
  if (!isVariableDeclaration(declaration)) {
    return own;
  }
  const list = declaration.parent;
  const withList = withFlags(own, syntacticModifierFlags(list));
  if (isVariableStatement(list.parent)) {
    return withFlags(withList, syntacticModifierFlags(list.parent));
  }
  return withList;
};

/**
 * Tells whether a declaration is exported, counting an export keyword on its enclosing statement.
 */
export const hasExportModifier = (node: Node): boolean =>
  hasFlag(combinedModifierFlags(node), ModifierFlags.Export);

/** Node naming the member in a property or element access, falling back to the access itself. */
const nameOfAccess = (node: AccessExpression): Node => {
  if (isPropertyAccessExpression(node)) {
    return node.name;
  }
  if (isStringOrNumericLiteralLike(node.argumentExpression)) {
    return node.argumentExpression;
  }
  return node;
};

/**
 * Member name declared by a JavaScript assignment such as exports.x = ..., skipping whole-module
 * assignments.
 */
const assignmentName = (node: BinaryExpression, inJsFile: boolean): Option.Option<Node> => {
  const kind = getAssignmentDeclarationKind(node, inJsFile);
  if (kind === AssignmentKind.ModuleExports || kind === AssignmentKind.None) {
    return Option.none();
  }
  return Option.map(Option.liftPredicate(node.left, isAccessExpression), nameOfAccess);
};

/** Property name argument of an Object.defineProperty style call. */
const definedPropertyName = (node: CallExpression): Option.Option<Node> => {
  const [, property] = node.arguments;
  return Option.fromNullishOr(property);
};

/** Name node of an ordinary declaration or access, with export declarations having none. */
const nameOfNamedNode = (node: Node): Option.Option<Node> => {
  if (isAccessExpression(node)) {
    return Option.some(nameOfAccess(node));
  }
  if (isExportDeclaration(node)) {
    return Option.none();
  }
  return declaredName(node);
};

/**
 * Name node of any declaration kind the binder handles, including JavaScript assignments and
 * defineProperty calls.
 */
const nameOfDeclaration = (node: Node, inJsFile: boolean): Option.Option<Node> => {
  if (isBinaryExpression(node)) {
    return assignmentName(node, inJsFile);
  }
  if (isCallExpression(node)) {
    return definedPropertyName(node);
  }
  return nameOfNamedNode(node);
};

/** Tells whether a module declaration is a declare global block. */
const isGlobalScopeAugmentation = (node: ModuleDeclaration): boolean =>
  isIdentifier(node.name) &&
  node.name.text === "global" &&
  node.keyword !== SyntaxKind.NamespaceKeyword;

/** Tells whether a module declaration names a quoted module or augments the global scope. */
export const isAmbientModule = (node: Node): node is ModuleDeclaration =>
  isModuleDeclaration(node) && (isStringLiteral(node.name) || isGlobalScopeAugmentation(node));

/**
 * Symbol name of an ambient module: __global for global augmentation, otherwise the quoted module
 * name.
 */
const ambientModuleName = (name: Node): string => {
  if (isIdentifier(name)) {
    return "__global";
  }
  return `"${Option.getOrElse(nameText(name), () => "")}"`;
};

/** Symbol name for a declaration that has a name node, escaped as the binder keys it. */
const nameOfNamedDeclaration = (node: Node, name: Node): Option.Option<string> => {
  if (isAmbientModule(node)) {
    return Option.some(ambientModuleName(name));
  }
  if (isAccessExpression(name)) {
    return getElementOrPropertyAccessName(name);
  }
  return Option.map(nameText(name), escapeLeadingUnderscores);
};

/** Reserved symbol name for declarations without a name, such as export * or export =. */
const unnamedDeclarationName = (node: Node): Option.Option<string> => {
  if (node.kind === SyntaxKind.ExportDeclaration) {
    return Option.some("__export");
  }
  if (node.kind === SyntaxKind.SourceFile || node.kind === SyntaxKind.BinaryExpression) {
    return Option.some("export=");
  }
  return Option.none();
};

/**
 * Symbol name the binder files a declaration under, as the TypeScript compiler's getDeclarationName
 * computes it.
 */
export const declarationName: {
  (inJsFile: boolean): (node: Node) => Option.Option<string>;
  (node: Node, inJsFile: boolean): Option.Option<string>;
} = Fn.dual(DATA_FIRST_ARITY, (node: Node, inJsFile: boolean): Option.Option<string> => {
  if (isExportAssignment(node)) {
    return Option.liftPredicate(node, () => node.isExportEquals).pipe(
      Option.match({
        onNone: () => "default",
        onSome: () => "export=",
      }),
      Option.some,
    );
  }
  return Option.match(nameOfDeclaration(node, inJsFile), {
    onNone: () => unnamedDeclarationName(node),
    onSome: (name) => nameOfNamedDeclaration(node, name),
  });
});
