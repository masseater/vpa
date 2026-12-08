import { Array as Arr, Option, pipe, Function as Fn } from "effect";
import { escapeLeadingUnderscores as escapeSymbolName, getNameOfDeclaration } from "tsrs/ast";
import type { Declaration, Expression, Node, SourceFile } from "tsrs/ast";
import {
  isBinaryExpression,
  isClassDeclaration,
  isEnumDeclaration,
  isExportAssignment,
  isExportSpecifier,
  isExpression,
  isFunctionDeclaration,
  isIdentifier,
  isImportClause,
  isImportEqualsDeclaration,
  isImportSpecifier,
  isInterfaceDeclaration,
  isModuleDeclaration,
  isNamespaceExport,
  isNamespaceImport,
  isSourceFile,
  isTypeAliasDeclaration,
  isVariableDeclaration,
} from "tsrs/ast/is";
import { SymbolFlags } from "tsrs/sync";
import type { Symbol as CheckerSymbol } from "tsrs/sync";

import { escapeLeadingUnderscores } from "./binder-symbols.ts";
import type { BoundSymbol } from "./binder-symbols.ts";
import { bindingOf } from "./binder.ts";
import type { CheckerSession } from "./checker-session.ts";
import { hasFlag } from "./flags.ts";
import { sourceFileOf } from "./source-file.ts";

/**
 * Argument count at which the symbol converter is called data-first rather than curried.
 * @hime5 vite-plus-adopt.checker-symbols.data-first-arity
 */
const DATA_FIRST_ARITY = 2;

/** A symbol from either the local binder or the TypeScript checker. */
export type AnySymbol = BoundSymbol | CheckerSymbol;

/** Converts a symbol of either origin into the checker's symbol for the same declaration. */
type SymbolConverter = (session: CheckerSession, symbol: AnySymbol) => CheckerSymbol;

/**
 * Symbol name TypeScript gives to a CommonJS export assignment.
 * @hime5 vite-plus-adopt.checker-symbols.export-equals
 */
export const EXPORT_EQUALS = "export=";

/** Tells whether a symbol already comes from the TypeScript checker. */
export const isCheckerSymbol = (symbol: AnySymbol): symbol is CheckerSymbol =>
  "getExports" in symbol;

/** The first declaration a bound symbol was made from, if it has any. */
const firstDeclaration = (symbol: BoundSymbol): Option.Option<Node> =>
  Option.fromNullishOr(symbol.declarations).pipe(
    Option.flatMap((declarations) => Arr.head(declarations)),
  );

/**
 * Kinds of declaration or expression that TypeScript can find a name node for.
 * @hime5 vite-plus-adopt.checker-symbols.nameable-guards
 */
const NAMEABLE_GUARDS: readonly ((node: Node) => boolean)[] = [
  isExpression,
  isFunctionDeclaration,
  isClassDeclaration,
  isVariableDeclaration,
  isModuleDeclaration,
  isEnumDeclaration,
  isInterfaceDeclaration,
  isTypeAliasDeclaration,
  isImportEqualsDeclaration,
  isImportClause,
  isImportSpecifier,
  isNamespaceImport,
  isExportSpecifier,
  isExportAssignment,
  isNamespaceExport,
];

/** Tells whether a node is a declaration or expression whose name node can be asked for. */
const isNameable = (node: Node): node is Declaration | Expression =>
  pipe(
    NAMEABLE_GUARDS,
    Arr.some((guard) => guard(node)),
  );

/**
 * The node to ask the checker about for a declaration, its name when it has one and otherwise
 * itself.
 */
const nameNode = (declaration: Node): Node =>
  Option.liftPredicate(declaration, isNameable).pipe(
    Option.flatMapNullishOr((nameable) => getNameOfDeclaration(nameable)),
    Option.getOrElse(() => declaration),
  );

/** Error raised when the checker has no symbol for a declaration the binder knows. */
const missingSymbol = (symbol: BoundSymbol): Error =>
  new Error(`TypeScript has no symbol for ${symbol.name}`);

/** Looks up the checker's symbol of a module file. */
const fromSourceFile = (
  session: CheckerSession,
  file: SourceFile,
  symbol: BoundSymbol,
): CheckerSymbol =>
  Option.fromNullishOr(
    session.checker.getSymbolOfSourceFile(`${session.mountPath}${file.fileName}`),
  ).pipe(Option.getOrThrowWith(() => missingSymbol(symbol)));

/** Tells whether a bound symbol stands for a whole module file. */
const isFileSymbol = (symbol: BoundSymbol): boolean =>
  firstDeclaration(symbol).pipe(Option.exists((declaration) => isSourceFile(declaration)));

/** Finds the checker's symbol through the exports of the module that declares it. */
const fromParentExports = (
  session: CheckerSession,
  symbol: BoundSymbol,
  convert: SymbolConverter,
): Option.Option<CheckerSymbol> =>
  Option.fromNullishOr(symbol.parent).pipe(
    Option.filter((parent) => isFileSymbol(parent)),
    Option.flatMap((parent) =>
      Option.fromNullishOr(
        convert(session, parent).getExports().get(escapeSymbolName(symbol.name)),
      ),
    ),
  );

/** Finds the checker's symbol at the position of a declaration's name. */
const fromPosition = (
  session: CheckerSession,
  declaration: Node,
  symbol: BoundSymbol,
): CheckerSymbol => {
  const file = sourceFileOf(declaration);
  const found = session.checker.getSymbolAtPosition(
    `${session.mountPath}${file.fileName}`,
    nameNode(declaration).getStart(file),
  );
  return Option.fromNullishOr(found).pipe(Option.getOrThrowWith(() => missingSymbol(symbol)));
};

/** Converts a bound symbol to the checker's by its module, its module's exports or its position. */
const fromBound = (
  session: CheckerSession,
  symbol: BoundSymbol,
  convert: SymbolConverter,
): CheckerSymbol => {
  const declaration = firstDeclaration(symbol).pipe(
    Option.getOrThrowWith(() => new Error(`Symbol ${symbol.name} has no declaration`)),
  );
  if (isSourceFile(declaration)) {
    return fromSourceFile(session, declaration, symbol);
  }
  return fromParentExports(session, symbol, convert).pipe(
    Option.getOrElse(() => fromPosition(session, declaration, symbol)),
  );
};

/**
 * Converts a symbol from the local binder into the matching TypeScript checker symbol, passing
 * checker symbols through.
 */
export const toCheckerSymbol: {
  (symbol: AnySymbol): (session: CheckerSession) => CheckerSymbol;
  (session: CheckerSession, symbol: AnySymbol): CheckerSymbol;
} = Fn.dual(DATA_FIRST_ARITY, (session: CheckerSession, symbol: AnySymbol): CheckerSymbol => {
  if (isCheckerSymbol(symbol)) {
    return symbol;
  }
  return fromBound(session, symbol, toCheckerSymbol);
});

/** The identifier a CommonJS export assignment assigns, if it assigns a plain name. */
const assignedIdentifier = (declaration: Node): Option.Option<Node> => {
  if (isBinaryExpression(declaration)) {
    return Option.liftPredicate(declaration.right, (node) => isIdentifier(node));
  }
  if (isExportAssignment(declaration)) {
    return Option.liftPredicate(declaration.expression, (node) => isIdentifier(node));
  }
  return Option.none();
};

/** The file-local bound symbol an identifier refers to. */
const localNamed = (identifier: Node): Option.Option<BoundSymbol> =>
  bindingOf(sourceFileOf(identifier)).pipe(
    Option.flatMap((binding) =>
      Option.liftPredicate(identifier, (node) => isIdentifier(node)).pipe(
        Option.flatMap((node) =>
          Option.fromNullishOr(binding.locals.entries.get(escapeLeadingUnderscores(node.text))),
        ),
      ),
    ),
  );

/**
 * Members assigned onto the value a module exports through export assignment, which act as its
 * named exports.
 */
export const boundExpandoExports = (moduleSymbol: BoundSymbol): readonly BoundSymbol[] =>
  Option.fromNullishOr(moduleSymbol.exports).pipe(
    Option.flatMap((exports) => Option.fromNullishOr(exports.get(EXPORT_EQUALS))),
    Option.flatMap((exportEquals) => firstDeclaration(exportEquals)),
    Option.flatMap((declaration) => assignedIdentifier(declaration)),
    Option.flatMap((identifier) => localNamed(identifier)),
    Option.flatMap((local) => Option.fromNullishOr(local.exports)),
    Option.map((members) =>
      pipe(
        [...members.values()],
        Arr.filter((member) => hasFlag(member.flags, SymbolFlags.Assignment)),
      ),
    ),
    Option.getOrElse((): readonly BoundSymbol[] => []),
  );
