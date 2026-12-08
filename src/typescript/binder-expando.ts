import { Option, Predicate, Array as Arr, pipe } from "effect";
import type { BinaryExpression, CallExpression, Node } from "tsrs/ast";
import {
  isBinaryExpression,
  isCallExpression,
  isIdentifier,
  isObjectLiteralExpression,
  isSourceFile,
} from "tsrs/ast/is";
import { SymbolFlags } from "tsrs/sync";

import {
  bindExportsPropertyAssignment,
  forEachIdentifierInEntityName,
  isExportsOrModuleExportsOrAlias,
  lookupIdentifier,
  memberOfAccess,
} from "./binder-cjs.ts";
import { declare, exportsOf } from "./binder-declarations.ts";
import type { FileBinding, Scope, SymbolFlagPair } from "./binder-declarations.ts";
import {
  hasFunctionLikeExpandoInitializer,
  isExpandoSymbol,
  isFunctionSymbol,
} from "./binder-expando-symbol.ts";
import type { BoundSymbol } from "./binder-symbols.ts";
import { isAccessExpression, isDynamicElementAccess, leftmostRoot } from "./binder-syntax.ts";
import type { AccessExpression } from "./binder-syntax.ts";
import { EMPTY, combineFlags, hasFlag, withFlags, withoutFlags } from "./flags.ts";

/**
 * Position of the property descriptor among the arguments of Object.defineProperty.
 * @hime5 vite-plus-adopt.binder-expando.descriptor-argument
 */
const DESCRIPTOR_ARGUMENT = 2;

/**
 * Symbol flags of a namespace that a JavaScript property assignment creates implicitly.
 * @hime5 vite-plus-adopt.binder-expando.namespace-flags
 */
const NAMESPACE_FLAGS: SymbolFlagPair = {
  includes: combineFlags(SymbolFlags.Module, SymbolFlags.Assignment),
  excludes: withoutFlags(SymbolFlags.ValueModuleExcludes, SymbolFlags.Assignment),
};

/**
 * Symbol flags of an expando member assigned a function.
 * @hime5 vite-plus-adopt.binder-expando.method-flags
 */
const METHOD_FLAGS: SymbolFlagPair = {
  includes: SymbolFlags.Method,
  excludes: SymbolFlags.MethodExcludes,
};

/**
 * Symbol flags of an expando member assigned any other value.
 * @hime5 vite-plus-adopt.binder-expando.property-flags
 */
const PROPERTY_FLAGS: SymbolFlagPair = {
  includes: SymbolFlags.Property,
  excludes: SymbolFlags.PropertyExcludes,
};

/**
 * Symbol flags a get or set entry in a property descriptor adds to the defined member.
 * @hime5 vite-plus-adopt.binder-expando.accessor-flags
 */
const ACCESSOR_FLAGS: readonly (readonly [string, SymbolFlagPair])[] = [
  [
    "set",
    {
      includes: combineFlags(SymbolFlags.SetAccessor, SymbolFlags.Property),
      excludes: SymbolFlags.SetAccessorExcludes,
    },
  ],
  [
    "get",
    {
      includes: combineFlags(SymbolFlags.GetAccessor, SymbolFlags.Property),
      excludes: SymbolFlags.GetAccessorExcludes,
    },
  ],
];

/** Resolves an identifier or a chain of property accesses to the symbol it names. */
const lookupSymbolForPropertyAccess = (
  binding: FileBinding,
  node: Node,
): Option.Option<BoundSymbol> => {
  if (isIdentifier(node)) {
    return lookupIdentifier(binding, node);
  }
  if (!isAccessExpression(node)) {
    return Option.none();
  }
  return memberOfAccess(lookupSymbolForPropertyAccess(binding, node.expression))(node);
};

/** Tells whether a resolved symbol is an import alias. */
const isAliasSymbol = (symbol: Option.Option<BoundSymbol>): boolean =>
  Option.exists(symbol, (found) => hasFlag(found.flags, SymbolFlags.Alias));

/** Records a name as a namespace declaration, creating its symbol under the parent when missing. */
const addNamespaceDeclaration =
  (binding: FileBinding) =>
  (
    name: Node,
    symbol: Option.Option<BoundSymbol>,
    parent: Option.Option<BoundSymbol>,
  ): Option.Option<BoundSymbol> => {
    if (Option.isSome(symbol)) {
      symbol.value.addDeclaration(name, NAMESPACE_FLAGS.includes);
      return symbol;
    }
    return parent.pipe(
      Option.map((owner) =>
        declare(binding, {
          target: exportsOf(Option.some(owner)),
          node: name,
          flags: NAMESPACE_FLAGS,
        }),
      ),
    );
  };

/** Creates namespace symbols for each name of a dotted chain that no declaration provides yet. */
const bindMissingNamespaces = (
  binding: FileBinding,
  entityName: Node,
): Option.Option<BoundSymbol> =>
  forEachIdentifierInEntityName(binding, {
    node: entityName,
    containerIsFile: true,
    action: addNamespaceDeclaration(binding),
  });

/** Keys written in the descriptor object of an Object.defineProperty call. */
const descriptorPropertyNames = (call: CallExpression): readonly string[] => {
  const descriptor = call.arguments[DESCRIPTOR_ARGUMENT];
  if (Predicate.isUndefined(descriptor) || !isObjectLiteralExpression(descriptor)) {
    return [];
  }
  return pipe(
    descriptor.properties,
    Arr.flatMap((property) => {
      if ("name" in property && isIdentifier(property.name)) {
        return [property.name.text];
      }
      return [];
    }),
  );
};

/** Combined symbol flags of the getter and setter a defineProperty descriptor declares. */
const accessorFlags = (call: CallExpression): SymbolFlagPair => {
  const names = descriptorPropertyNames(call);
  const matched = pipe(
    ACCESSOR_FLAGS,
    Arr.filter(([name]) => names.includes(name)),
    Arr.map(([, flags]) => flags),
  );
  return {
    includes: combineFlags(
      ...pipe(
        matched,
        Arr.map((flags) => flags.includes),
      ),
    ),
    excludes: combineFlags(
      ...pipe(
        matched,
        Arr.map((flags) => flags.excludes),
      ),
    ),
  };
};

/** Chooses method, accessor or property flags for a member attached to a function or object. */
const expandoMemberFlags = (declaration: Node): SymbolFlagPair => {
  if (hasFunctionLikeExpandoInitializer(declaration)) {
    return METHOD_FLAGS;
  }
  if (isCallExpression(declaration)) {
    const accessors = accessorFlags(declaration);
    if (accessors.includes !== EMPTY) {
      return accessors;
    }
  }
  return PROPERTY_FLAGS;
};

/** Declares a member on the exports of a symbol that accepts expando assignments. */
const bindExpandoMember = (
  binding: FileBinding,
  declaration: Node,
  namespace: Option.Option<BoundSymbol>,
): void => {
  const owner = namespace.pipe(Option.filter(isExpandoSymbol));
  if (Option.isNone(owner)) {
    return;
  }
  owner.value.openExports();
  const flags = expandoMemberFlags(declaration);
  declare(binding, {
    target: exportsOf(owner),
    node: declaration,
    flags: {
      includes: withFlags(flags.includes, SymbolFlags.Assignment),
      excludes: withoutFlags(flags.excludes, SymbolFlags.Assignment),
    },
  });
};

/** Node that holds a chain of nested binary expressions. */
const parentOfBinaryChain = (node: Node): Node => {
  let current = node;
  while (isBinaryExpression(current.parent)) {
    current = current.parent;
  }
  return current.parent;
};

/** Tells whether a property assignment is a statement at the top of the file. */
const isTopLevelNamespaceAssignment = (access: AccessExpression): boolean => {
  if (isBinaryExpression(access.parent)) {
    return isSourceFile(parentOfBinaryChain(access.parent).parent);
  }
  return isSourceFile(access.parent.parent);
};

/** Symbol that an assigned property belongs to, creating namespaces for top-level chains. */
const namespaceFor = (
  binding: FileBinding,
  target: Node,
  isTopLevel: boolean,
): Option.Option<BoundSymbol> => {
  const found = lookupSymbolForPropertyAccess(binding, target);
  if (isTopLevel && !isAliasSymbol(found)) {
    return bindMissingNamespaces(binding, target);
  }
  return found;
};

/**
 * Tells whether a property assignment declares nothing, as in TypeScript outside functions or
 * through an alias.
 */
const skipsPropertyAssignment = (binding: FileBinding, left: AccessExpression): boolean =>
  (!binding.isJs && !isFunctionSymbol(lookupSymbolForPropertyAccess(binding, left.expression))) ||
  isAliasSymbol(lookupIdentifier(binding, leftmostRoot(left)));

/** Declares the member a property assignment adds to its namespace. */
const bindPropertyOfNamespace = (binding: FileBinding, left: AccessExpression): void => {
  const namespace = namespaceFor(binding, left.expression, isTopLevelNamespaceAssignment(left));
  if (!isDynamicElementAccess(left)) {
    bindExpandoMember(binding, left, namespace);
  }
};

/** Left side of an assignment when it is a property access that declares a symbol. */
const bindableAccess = (
  binding: FileBinding,
  node: BinaryExpression,
  scope: Scope,
): Option.Option<AccessExpression> =>
  Option.liftPredicate(node.left, isAccessExpression).pipe(
    Option.filter((left) => scope.containerIsFile && !skipsPropertyAssignment(binding, left)),
  );

/** Tells whether an assignment writes through exports, module.exports or an alias of them. */
const isExportsAliasAccess = (binding: FileBinding, left: AccessExpression): boolean =>
  isIdentifier(left.expression) && isExportsOrModuleExportsOrAlias(binding, left.expression);

/** Binds a JavaScript property assignment as a CommonJS export or an expando member. */
export const bindSpecialPropertyAssignment = (
  binding: FileBinding,
  node: BinaryExpression,
  scope: Scope,
): void => {
  const left = bindableAccess(binding, node, scope);
  if (Option.isNone(left)) {
    return;
  }
  if (isExportsAliasAccess(binding, left.value)) {
    bindExportsPropertyAssignment(binding, node, scope);
    return;
  }
  bindPropertyOfNamespace(binding, left.value);
};

/** Binds the member an Object.defineProperty call adds to a file-level object. */
export const bindObjectDefinePropertyAssignment = (
  binding: FileBinding,
  call: CallExpression,
  scope: Scope,
): void => {
  const [target] = call.arguments;
  if (!scope.containerIsFile || Predicate.isUndefined(target)) {
    return;
  }
  const isTopLevel = isSourceFile(call.parent.parent);
  bindExpandoMember(binding, call, namespaceFor(binding, target, isTopLevel));
};
