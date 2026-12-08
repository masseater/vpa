import { Option, Array as Arr, pipe } from "effect";
import { escapeLeadingUnderscores as escapeSymbolName } from "tsrs/ast";
import { ObjectFlags, SignatureKind, SymbolFlags, TypeFlags, isObjectType } from "tsrs/sync";
import type { Checker, Symbol as CheckerSymbol, Type } from "tsrs/sync";

import { openCheckerSession } from "./checker-session.ts";
import type { CheckerProgram, CheckerSession } from "./checker-session.ts";
import {
  EXPORT_EQUALS,
  boundExpandoExports,
  isCheckerSymbol,
  toCheckerSymbol,
} from "./checker-symbols.ts";
import type { AnySymbol } from "./checker-symbols.ts";
import { hasFlag, withFlags } from "./flags.ts";
import { isTypeOnlyImportOrExportDeclaration } from "./type-only.ts";

/**
 * Subset of the TypeScript checker the export analysis uses, accepting both binder and checker
 * symbols.
 */
export interface TypeCheckerFacade {
  readonly resolveExternalModuleSymbol: (symbol: AnySymbol) => CheckerSymbol;
  readonly getTypeOfSymbol: (symbol: AnySymbol) => Type;
  readonly getExportsAndPropertiesOfModule: (symbol: AnySymbol) => readonly AnySymbol[];
  readonly getSymbolFlags: (symbol: AnySymbol, excludeTypeOnlyMeanings: boolean) => number;
  readonly getAliasedSymbol: (symbol: AnySymbol) => CheckerSymbol;
  readonly getAnyType: Checker["getAnyType"];
  readonly isArrayLikeType: Checker["isArrayLikeType"];
  readonly getPropertyOfType: Checker["getPropertyOfType"];
  readonly typeHasCallOrConstructSignatures: (type: Type) => boolean;
  readonly dispose: () => void;
}

/**
 * Name the checker gives its placeholder for a symbol that failed to resolve.
 * @hime5 vite-plus-adopt.checker.unknown-symbol-name
 */
const UNKNOWN = "unknown";

/**
 * Zero, for an empty declaration list or signature count.
 * @hime5 vite-plus-adopt.checker.none
 */
const NONE = 0;

/** Tells whether a symbol is an import or export alias. */
const isAlias = (symbol: AnySymbol): boolean => hasFlag(symbol.flags, SymbolFlags.Alias);

/** Recognizes the checker's placeholder for an unresolved alias target. */
const isUnknownSymbol = (symbol: CheckerSymbol): boolean =>
  symbol.name === UNKNOWN &&
  symbol.declarations.length === NONE &&
  symbol.flags === SymbolFlags.Property;

/** Symbol a module exposes through export =, or the module itself when it has none. */
const resolveExternalModuleSymbol = (session: CheckerSession, symbol: AnySymbol): CheckerSymbol => {
  const moduleSymbol = toCheckerSymbol(session, symbol);
  return Option.fromNullishOr(moduleSymbol.getExports().get(escapeSymbolName(EXPORT_EQUALS))).pipe(
    Option.map((exportEquals) => {
      if (isAlias(exportEquals)) {
        return session.checker.getAliasedSymbol(exportEquals);
      }
      return exportEquals;
    }),
    Option.getOrElse(() => moduleSymbol),
  );
};

/** Tells whether a type is an instance of a class. */
const isClassInstanceType = (type: Type): boolean =>
  isObjectType(type) && hasFlag(type.objectFlags, ObjectFlags.Class);

/** Tells whether a type is an array or tuple. */
const isListType = (checker: Checker, type: Type): boolean =>
  checker.isArrayType(type) || checker.isTupleType(type);

/**
 * Tells whether the properties of an export = value count as named exports, which excludes
 * primitives, class instances and lists.
 */
const shouldTreatPropertiesAsExports = (checker: Checker, type: Type): boolean =>
  !hasFlag(type.flags, TypeFlags.Primitive) &&
  !isClassInstanceType(type) &&
  !isListType(checker, type);

/** Members assigned onto a binder symbol in JavaScript that the checker's property list lacks. */
const expandosOf = (
  symbol: AnySymbol,
  properties: readonly CheckerSymbol[],
): readonly AnySymbol[] => {
  if (isCheckerSymbol(symbol)) {
    return [];
  }
  const names = new Set(
    pipe(
      properties,
      Arr.map((property) => property.name),
    ),
  );
  return pipe(
    boundExpandoExports(symbol),
    Arr.filter((member) => !names.has(member.name)),
  );
};

/** Properties of an export = value that act as named exports of the module. */
const propertiesAsExports = (
  session: CheckerSession,
  symbol: AnySymbol,
  exportEquals: CheckerSymbol,
): readonly AnySymbol[] => {
  const type = session.checker.getTypeOfSymbol(exportEquals);
  if (!shouldTreatPropertiesAsExports(session.checker, type)) {
    return [];
  }
  const properties = session.checker.getPropertiesOfType(type);
  return [...properties, ...expandosOf(symbol, properties)];
};

/** All names a module exports, adding properties of its export = value. */
const exportsAndPropertiesOf = (
  session: CheckerSession,
  symbol: AnySymbol,
): readonly AnySymbol[] => {
  const moduleSymbol = toCheckerSymbol(session, symbol);
  const exports = session.checker.getExportsOfModule(moduleSymbol);
  const exportEquals = resolveExternalModuleSymbol(session, moduleSymbol);
  if (exportEquals.id === moduleSymbol.id) {
    return exports;
  }
  return [...exports, ...propertiesAsExports(session, symbol, exportEquals)];
};

/** Tells whether any declaration of an alias is a type-only import or export. */
const aliasHasTypeOnlyDeclaration = (session: CheckerSession, symbol: CheckerSymbol): boolean =>
  pipe(
    symbol.declarations,
    Arr.some((handle) =>
      Option.exists(
        Option.fromNullishOr(handle.resolve(session.project)),
        isTypeOnlyImportOrExportDeclaration,
      ),
    ),
  );

/** Follows an alias chain and reports whether any link is type-only, guarding against cycles. */
const aliasChainIsTypeOnly = (session: CheckerSession, symbol: CheckerSymbol): boolean => {
  const seen = new Set<number>();
  const isUnvisitedAlias = (candidate: CheckerSymbol): boolean =>
    isAlias(candidate) && !seen.has(candidate.id);
  let current = Option.some(symbol).pipe(Option.filter((candidate) => isUnvisitedAlias(candidate)));
  while (Option.isSome(current)) {
    seen.add(current.value.id);
    if (aliasHasTypeOnlyDeclaration(session, current.value)) {
      return true;
    }
    current = Option.fromNullishOr(session.checker.getImmediateAliasedSymbol(current.value)).pipe(
      Option.filter((next) => isUnvisitedAlias(next)),
    );
  }
  return false;
};

/**
 * Symbol meanings of an alias merged with those of its target, or all meanings when the target is
 * unresolved.
 */
const resolvedAliasFlags = (
  session: CheckerSession,
  symbol: AnySymbol,
  target: CheckerSymbol,
): number => {
  const resolved = session.checker.getAliasedSymbol(target);
  if (resolved.id === target.id) {
    return symbol.flags;
  }
  if (isUnknownSymbol(resolved)) {
    return SymbolFlags.All;
  }
  return withFlags(symbol.flags, resolved.flags);
};

/**
 * Symbol meanings as the checker's getSymbolFlags reports them, optionally ignoring meanings
 * reached through type-only aliases.
 */
const symbolFlagsOf = (
  session: CheckerSession,
  symbol: AnySymbol,
  excludeTypeOnlyMeanings: boolean,
): number => {
  if (!isAlias(symbol)) {
    return symbol.flags;
  }
  const target = toCheckerSymbol(session, symbol);
  if (excludeTypeOnlyMeanings && aliasChainIsTypeOnly(session, target)) {
    return symbol.flags;
  }
  return resolvedAliasFlags(session, symbol, target);
};

/** Tells whether a type can be called or constructed. */
const hasCallOrConstructSignatures = (checker: Checker, type: Type): boolean =>
  checker.getSignaturesOfType(type, SignatureKind.Call).length > NONE ||
  checker.getSignaturesOfType(type, SignatureKind.Construct).length > NONE;

/** Opens a checker session over a program and exposes the queries the export analysis needs. */
export const createTypeChecker = (program: CheckerProgram): TypeCheckerFacade => {
  const session = openCheckerSession(program);
  const { checker } = session;
  return {
    resolveExternalModuleSymbol: (symbol) => resolveExternalModuleSymbol(session, symbol),
    getTypeOfSymbol: (symbol) => checker.getTypeOfSymbol(toCheckerSymbol(session, symbol)),
    getExportsAndPropertiesOfModule: (symbol) => exportsAndPropertiesOf(session, symbol),
    getSymbolFlags: (symbol, excludeTypeOnlyMeanings) =>
      symbolFlagsOf(session, symbol, excludeTypeOnlyMeanings),
    getAliasedSymbol: (symbol) => checker.getAliasedSymbol(toCheckerSymbol(session, symbol)),
    getAnyType: checker.getAnyType,
    isArrayLikeType: checker.isArrayLikeType,
    getPropertyOfType: checker.getPropertyOfType,
    typeHasCallOrConstructSignatures: (type) => hasCallOrConstructSignatures(checker, type),
    dispose: session.dispose,
  };
};
