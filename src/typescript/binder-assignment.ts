import { Option, Function as Fn, Array as Arr } from "effect";
import { SyntaxKind } from "tsrs/ast";
import type { BinaryExpression, CallExpression, Node } from "tsrs/ast";
import { isBinaryExpression, isCallExpression, isObjectLiteralExpression } from "tsrs/ast/is";

import {
  STATIC_ACCESS,
  STATIC_NAME,
  getElementOrPropertyAccessName,
  getRightMostAssignedExpression,
  isAccessExpression,
  isBindableObjectDefinePropertyCall,
  isBindableStatic,
  isDynamicElementAccess,
  isExportsIdentifier,
  isModuleExportsAccessExpression,
  isNamedIdentifier,
  isThisKeyword,
  isVoidZero,
} from "./binder-syntax.ts";
import type { AccessExpression } from "./binder-syntax.ts";

/**
 * Argument count at which the dual assignment classifier is called with the node first instead of
 * curried.
 * @hime5 vite-plus-adopt.binder-assignment.data-first-arity
 */
const DATA_FIRST_ARITY = 2;

/**
 * Kinds of JavaScript assignment that the binder treats as declarations, mirroring the TypeScript
 * compiler's classification of CommonJS exports, prototype members and expando properties.
 * @hime5 vite-plus-adopt.binder-assignment.assignment-kind
 */
export const AssignmentKind = {
  None: "None",
  ExportsProperty: "ExportsProperty",
  ModuleExports: "ModuleExports",
  PrototypeProperty: "PrototypeProperty",
  ThisProperty: "ThisProperty",
  Property: "Property",
  Prototype: "Prototype",
  ObjectDefinePropertyValue: "ObjectDefinePropertyValue",
  ObjectDefinePropertyExports: "ObjectDefinePropertyExports",
  ObjectDefinePrototypeProperty: "ObjectDefinePrototypeProperty",
} as const;

/** One of the assignment kinds an expression can be classified as. */
export type AssignmentDeclarationKind = (typeof AssignmentKind)[keyof typeof AssignmentKind];

/**
 * Property name that marks an access as reaching a constructor's prototype object.
 * @hime5 vite-plus-adopt.binder-assignment.prototype-property-name
 */
const PROTOTYPE = "prototype";

/**
 * Tells whether an expression is a static access ending in `.prototype`, such as `Foo.prototype`.
 */
export const isPrototypeAccess = (node: Node): boolean =>
  isAccessExpression(node) &&
  isBindableStatic(node, STATIC_ACCESS) &&
  Option.contains(getElementOrPropertyAccessName(node), PROTOTYPE);

/**
 * Classifies an Object.defineProperty call by its target: exports, a prototype, or an ordinary
 * object.
 */
const definePropertyTargetKind = (target: Node): AssignmentDeclarationKind => {
  if (isExportsIdentifier(target) || isModuleExportsAccessExpression(target)) {
    return AssignmentKind.ObjectDefinePropertyExports;
  }
  if (isPrototypeAccess(target)) {
    return AssignmentKind.ObjectDefinePrototypeProperty;
  }
  return AssignmentKind.ObjectDefinePropertyValue;
};

/**
 * Classifies a call expression, which declares something only when it is a bindable
 * Object.defineProperty call.
 */
const callAssignmentKind = (node: CallExpression): AssignmentDeclarationKind => {
  const [target] = node.arguments;
  if (!isBindableObjectDefinePropertyCall(node)) {
    return AssignmentKind.None;
  }
  return Option.match(Option.fromNullishOr(target), {
    onNone: () => AssignmentKind.None,
    onSome: definePropertyTargetKind,
  });
};

/**
 * Walks down a chain of property accesses to the innermost one, whose object is the root of the
 * chain.
 */
const leftmostAccess = (node: AccessExpression): AccessExpression => {
  let current = node;
  while (isAccessExpression(current.expression)) {
    current = current.expression;
  }
  return current;
};

/** Tells whether an access is made on `exports` or on `module.exports`. */
const isExportsTarget = (nextToLast: AccessExpression): boolean =>
  isNamedIdentifier(nextToLast.expression, "exports") ||
  (isNamedIdentifier(nextToLast.expression, "module") &&
    Option.contains(getElementOrPropertyAccessName(nextToLast), "exports"));

/**
 * Pairs a predicate with the assignment kind it yields, so classification reads as an ordered rule
 * list.
 */
type KindRule<Subject> = readonly [
  matches: (subject: Subject) => boolean,
  kind: AssignmentDeclarationKind,
];

/**
 * Returns the kind of the first rule whose predicate accepts the subject, or none when no rule
 * matches.
 */
const firstMatchingKind = <Subject>(
  rules: readonly KindRule<Subject>[],
  subject: Subject,
): AssignmentDeclarationKind =>
  Arr.findFirst(rules, ([matches]) => matches(subject)).pipe(
    Option.map(([, kind]) => kind),
    Option.getOrElse((): AssignmentDeclarationKind => AssignmentKind.None),
  );

/**
 * Tells whether an assignment target is a static property chain rooted in `exports` or
 * `module.exports`.
 */
const isExportsProperty = (left: AccessExpression): boolean =>
  isExportsTarget(leftmostAccess(left)) && isBindableStatic(left, STATIC_ACCESS);

/**
 * Tells whether an assignment target is a statically named or dynamically keyed property of a
 * bindable object.
 */
const isNamedProperty = (left: AccessExpression): boolean =>
  isBindableStatic(left, STATIC_NAME) || isDynamicElementAccess(left);

/** Follows chained assignments like `a = b = c` to the value finally assigned. */
const initializerOfBinary = (node: BinaryExpression): Node => {
  let current = node;
  while (isBinaryExpression(current.right)) {
    current = current.right;
  }
  return current.right;
};

/** Recognizes `Foo.prototype = { ... }`, which replaces a prototype with an object literal. */
const isPrototypeObjectAssignment = (node: BinaryExpression, left: AccessExpression): boolean =>
  isBindableStatic(left.expression, STATIC_NAME) &&
  Option.contains(getElementOrPropertyAccessName(left), PROTOTYPE) &&
  isObjectLiteralExpression(initializerOfBinary(node));

/**
 * Accepts a simple `=` assignment unless its value is `void 0`, which TypeScript ignores as a
 * declaration.
 */
const isPlainAssignment = (node: BinaryExpression): boolean =>
  node.operatorToken.kind === SyntaxKind.EqualsToken &&
  !isVoidZero(getRightMostAssignedExpression(node));

/** Gives the property access on the left of a plain assignment, when there is one. */
const assignedAccess = (node: BinaryExpression): Option.Option<AccessExpression> =>
  Option.liftPredicate(node.left, isAccessExpression).pipe(
    Option.filter(() => isPlainAssignment(node)),
  );

/** An assignment expression together with the property access it writes to. */
interface AccessAssignment {
  readonly node: BinaryExpression;
  readonly left: AccessExpression;
}

/** Wraps a predicate so it applies only when the accessed object is a statically bindable name. */
const onStaticName =
  (matches: (left: AccessExpression) => boolean) =>
  ({ left }: AccessAssignment): boolean =>
    isBindableStatic(left.expression, STATIC_NAME) && matches(left);

/**
 * Ordered rules that classify an assignment to a property access, checked from the most specific
 * pattern to the most general.
 * @hime5 vite-plus-adopt.binder-assignment.access-assignment-kinds
 */
const ACCESS_ASSIGNMENT_KINDS: readonly KindRule<AccessAssignment>[] = [
  [({ node, left }): boolean => isPrototypeObjectAssignment(node, left), AssignmentKind.Prototype],
  [({ left }): boolean => isThisKeyword(left.expression), AssignmentKind.ThisProperty],
  [({ left }): boolean => isModuleExportsAccessExpression(left), AssignmentKind.ModuleExports],
  [onStaticName((left) => isPrototypeAccess(left.expression)), AssignmentKind.PrototypeProperty],
  [onStaticName(isExportsProperty), AssignmentKind.ExportsProperty],
  [onStaticName(isNamedProperty), AssignmentKind.Property],
];

/**
 * Classifies a binary expression by the property access it assigns to, or none when it is not a
 * plain property assignment.
 */
const binaryAssignmentKind = (node: BinaryExpression): AssignmentDeclarationKind =>
  assignedAccess(node).pipe(
    Option.map((left) => firstMatchingKind(ACCESS_ASSIGNMENT_KINDS, { node, left })),
    Option.getOrElse((): AssignmentDeclarationKind => AssignmentKind.None),
  );

/**
 * Decides which declaration an assignment or defineProperty call makes, keeping only expando
 * properties outside JavaScript files as TypeScript does.
 */
export const getAssignmentDeclarationKind: {
  (inJsFile: boolean): (node: BinaryExpression | CallExpression) => AssignmentDeclarationKind;
  (node: BinaryExpression | CallExpression, inJsFile: boolean): AssignmentDeclarationKind;
} = Fn.dual(
  DATA_FIRST_ARITY,
  (node: BinaryExpression | CallExpression, inJsFile: boolean): AssignmentDeclarationKind => {
    const kind = Option.match(Option.liftPredicate(node, isCallExpression), {
      onNone: () =>
        Option.match(Option.liftPredicate(node, isBinaryExpression), {
          onNone: () => AssignmentKind.None,
          onSome: binaryAssignmentKind,
        }),
      onSome: callAssignmentKind,
    });
    if (kind === AssignmentKind.Property || inJsFile) {
      return kind;
    }
    return AssignmentKind.None;
  },
);
