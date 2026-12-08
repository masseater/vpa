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

/** @hime5 vite-plus-adopt.binder-assignment.data-first-arity Argument count at which the dual assignment classifier is called with the node first instead of curried. */
const DATA_FIRST_ARITY = 2;

/** @hime5 vite-plus-adopt.binder-assignment.assignment-kind Kinds of JavaScript assignment that the binder treats as declarations, mirroring the TypeScript compiler's classification of CommonJS exports, prototype members and expando properties. */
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

export type AssignmentDeclarationKind = (typeof AssignmentKind)[keyof typeof AssignmentKind];

/** @hime5 vite-plus-adopt.binder-assignment.prototype-property-name Property name that marks an access as reaching a constructor's prototype object. */
const PROTOTYPE = "prototype";

export const isPrototypeAccess = (node: Node): boolean =>
  isAccessExpression(node) &&
  isBindableStatic(node, STATIC_ACCESS) &&
  Option.contains(getElementOrPropertyAccessName(node), PROTOTYPE);

const definePropertyTargetKind = (target: Node): AssignmentDeclarationKind => {
  if (isExportsIdentifier(target) || isModuleExportsAccessExpression(target)) {
    return AssignmentKind.ObjectDefinePropertyExports;
  }
  if (isPrototypeAccess(target)) {
    return AssignmentKind.ObjectDefinePrototypeProperty;
  }
  return AssignmentKind.ObjectDefinePropertyValue;
};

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

const leftmostAccess = (node: AccessExpression): AccessExpression => {
  let current = node;
  while (isAccessExpression(current.expression)) {
    current = current.expression;
  }
  return current;
};

const isExportsTarget = (nextToLast: AccessExpression): boolean =>
  isNamedIdentifier(nextToLast.expression, "exports") ||
  (isNamedIdentifier(nextToLast.expression, "module") &&
    Option.contains(getElementOrPropertyAccessName(nextToLast), "exports"));

type KindRule<Subject> = readonly [
  matches: (subject: Subject) => boolean,
  kind: AssignmentDeclarationKind,
];

const firstMatchingKind = <Subject>(
  rules: readonly KindRule<Subject>[],
  subject: Subject,
): AssignmentDeclarationKind =>
  Arr.findFirst(rules, ([matches]) => matches(subject)).pipe(
    Option.map(([, kind]) => kind),
    Option.getOrElse((): AssignmentDeclarationKind => AssignmentKind.None),
  );

const isExportsProperty = (left: AccessExpression): boolean =>
  isExportsTarget(leftmostAccess(left)) && isBindableStatic(left, STATIC_ACCESS);

const isNamedProperty = (left: AccessExpression): boolean =>
  isBindableStatic(left, STATIC_NAME) || isDynamicElementAccess(left);

const initializerOfBinary = (node: BinaryExpression): Node => {
  let current = node;
  while (isBinaryExpression(current.right)) {
    current = current.right;
  }
  return current.right;
};

const isPrototypeObjectAssignment = (node: BinaryExpression, left: AccessExpression): boolean =>
  isBindableStatic(left.expression, STATIC_NAME) &&
  Option.contains(getElementOrPropertyAccessName(left), PROTOTYPE) &&
  isObjectLiteralExpression(initializerOfBinary(node));

const isPlainAssignment = (node: BinaryExpression): boolean =>
  node.operatorToken.kind === SyntaxKind.EqualsToken &&
  !isVoidZero(getRightMostAssignedExpression(node));

const assignedAccess = (node: BinaryExpression): Option.Option<AccessExpression> =>
  Option.liftPredicate(node.left, isAccessExpression).pipe(
    Option.filter(() => isPlainAssignment(node)),
  );

interface AccessAssignment {
  readonly node: BinaryExpression;
  readonly left: AccessExpression;
}

const onStaticName =
  (matches: (left: AccessExpression) => boolean) =>
  ({ left }: AccessAssignment): boolean =>
    isBindableStatic(left.expression, STATIC_NAME) && matches(left);

/** @hime5 vite-plus-adopt.binder-assignment.access-assignment-kinds Ordered rules that classify an assignment to a property access, checked from the most specific pattern to the most general. */
const ACCESS_ASSIGNMENT_KINDS: readonly KindRule<AccessAssignment>[] = [
  [({ node, left }): boolean => isPrototypeObjectAssignment(node, left), AssignmentKind.Prototype],
  [({ left }): boolean => isThisKeyword(left.expression), AssignmentKind.ThisProperty],
  [({ left }): boolean => isModuleExportsAccessExpression(left), AssignmentKind.ModuleExports],
  [onStaticName((left) => isPrototypeAccess(left.expression)), AssignmentKind.PrototypeProperty],
  [onStaticName(isExportsProperty), AssignmentKind.ExportsProperty],
  [onStaticName(isNamedProperty), AssignmentKind.Property],
];

const binaryAssignmentKind = (node: BinaryExpression): AssignmentDeclarationKind =>
  assignedAccess(node).pipe(
    Option.map((left) => firstMatchingKind(ACCESS_ASSIGNMENT_KINDS, { node, left })),
    Option.getOrElse((): AssignmentDeclarationKind => AssignmentKind.None),
  );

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
