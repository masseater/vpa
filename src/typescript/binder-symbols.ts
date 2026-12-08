import { Option, Predicate, String as Str, Function as Fn } from "effect";
import { NodeFlags, SyntaxKind } from "tsrs/ast";
import type { Node } from "tsrs/ast";
import { SymbolFlags } from "tsrs/sync";

import { SymbolTable } from "./binder-symbol-table.ts";
import { EMPTY, combineFlags, hasFlag, withFlags } from "./flags.ts";
import { isSourceFileJS, sourceFileOf } from "./source-file.ts";

/**
 * Argument count at which the export lookup takes the owner first instead of returning a curried
 * function.
 * @hime5 vite-plus-adopt.binder-symbols.data-first-arity
 */
const DATA_FIRST_ARITY = 2;

/**
 * Request to declare a node in a symbol table: the table, the parent symbol, the name and the flags
 * it adds and conflicts with.
 */
export interface SymbolDeclaration {
  readonly table: Option.Option<SymbolTable<BoundSymbol>>;
  readonly parent: Option.Option<BoundSymbol>;
  readonly node: Node;
  readonly name: Option.Option<string>;
  readonly includes: number;
  readonly excludes: number;
}

/**
 * Single underscore prepended to escape a name that starts with two underscores.
 * @hime5 vite-plus-adopt.binder-symbols.underscore
 */
const UNDERSCORE = "_";

/**
 * Prefix that marks a name needing escape, because internal symbol names start with two
 * underscores.
 * @hime5 vite-plus-adopt.binder-symbols.double-underscore
 */
const DOUBLE_UNDERSCORE = "__";

/**
 * Prefix of an escaped user name, which loses one underscore when unescaped.
 * @hime5 vite-plus-adopt.binder-symbols.triple-underscore
 */
const TRIPLE_UNDERSCORE = "___";

/**
 * Internal name given to a symbol whose declaration has no name or no table, matching TypeScript's
 * placeholder.
 * @hime5 vite-plus-adopt.binder-symbols.missing-name
 */
const MISSING_NAME = "__missing";

/** Turns an escaped symbol name back into the name written in source. */
export const unescapeLeadingUnderscores = (name: string): string => {
  if (Str.startsWith(TRIPLE_UNDERSCORE)(name)) {
    return Str.slice(UNDERSCORE.length)(name);
  }
  return name;
};

/** Escapes a source name so it cannot clash with internal names that start with two underscores. */
export const escapeLeadingUnderscores = (name: string): string => {
  if (Str.startsWith(DOUBLE_UNDERSCORE)(name)) {
    return `${UNDERSCORE}${name}`;
  }
  return name;
};

/** Tells whether a node sits in an ambient context such as a declaration file or declare block. */
const isAmbientNode = (node: Node): boolean => hasFlag(node.flags, NodeFlags.Ambient);

/**
 * Syntax kinds of JavaScript assignments that declare a symbol, which a real declaration replaces
 * as the value declaration.
 * @hime5 vite-plus-adopt.binder-symbols.assignment-declaration-kinds
 */
const ASSIGNMENT_DECLARATION_KINDS: ReadonlySet<SyntaxKind> = new Set([
  SyntaxKind.BinaryExpression,
  SyntaxKind.PropertyAccessExpression,
  SyntaxKind.ElementAccessExpression,
  SyntaxKind.Identifier,
  SyntaxKind.CallExpression,
]);

/**
 * Tells whether a declaration comes from a JavaScript assignment rather than declaration syntax.
 */
const isAssignmentDeclarationNode = (node: Node): boolean =>
  ASSIGNMENT_DECLARATION_KINDS.has(node.kind);

/**
 * Tells whether a declaration acts as a namespace, which a declaration of another kind replaces.
 */
const isEffectiveModuleDeclaration = (node: Node): boolean =>
  node.kind === SyntaxKind.ModuleDeclaration || node.kind === SyntaxKind.Identifier;

/**
 * Tells whether an ambient TypeScript declaration would displace a concrete one, which must not
 * happen.
 */
const isAmbientOverride = (existing: Node, node: Node): boolean =>
  isAmbientNode(node) && !isSourceFileJS(sourceFileOf(node)) && !isAmbientNode(existing);

/**
 * Tells whether a real declaration should take over from an assignment declaration as the value
 * declaration.
 */
const replacesAssignmentDeclaration = (existing: Node, node: Node): boolean =>
  !isAmbientOverride(existing, node) &&
  isAssignmentDeclarationNode(existing) &&
  !isAssignmentDeclarationNode(node);

/**
 * Tells whether a declaration of another kind should take over from a namespace as the value
 * declaration.
 */
const replacesModuleDeclaration = (existing: Node, node: Node): boolean =>
  existing.kind !== node.kind && isEffectiveModuleDeclaration(existing);

/**
 * Decides whether a new declaration becomes a symbol's value declaration in place of the existing
 * one, following TypeScript's binder.
 */
const replacesValueDeclaration = (existing: Node, node: Node): boolean =>
  replacesAssignmentDeclaration(existing, node) || replacesModuleDeclaration(existing, node);

/**
 * Symbol kinds that own an export table: classes, enums, namespaces and variables.
 * @hime5 vite-plus-adopt.binder-symbols.export-table-flags
 */
const EXPORT_TABLE_FLAGS = combineFlags(
  SymbolFlags.Class,
  SymbolFlags.Enum,
  SymbolFlags.Module,
  SymbolFlags.Variable,
);

/** Reads the name to symbol map of a symbol table. */
const entriesOf = (table: SymbolTable<BoundSymbol>): ReadonlyMap<string, BoundSymbol> =>
  table.entries;

export class BoundSymbol {
  public readonly escapedName: string;

  public readonly name: string;

  #flags: number;

  #declarations: readonly Node[] | undefined;

  #valueDeclaration: Node | undefined;

  #exports: Option.Option<SymbolTable<BoundSymbol>> = Option.none();

  #parent: BoundSymbol | undefined;

  #exportSymbol: BoundSymbol | undefined;

  public constructor(flags: number, escapedName: string) {
    this.#flags = flags;
    this.escapedName = escapedName;
    this.name = unescapeLeadingUnderscores(escapedName);
  }

  public get flags(): number {
    return this.#flags;
  }

  public get declarations(): readonly Node[] | undefined {
    return this.#declarations;
  }

  public get valueDeclaration(): Node | undefined {
    return this.#valueDeclaration;
  }

  public get exports(): ReadonlyMap<string, BoundSymbol> | undefined {
    return this.#exports.pipe(Option.map(entriesOf), Option.getOrUndefined);
  }

  public get parent(): BoundSymbol | undefined {
    return this.#parent;
  }

  public get exportSymbol(): BoundSymbol | undefined {
    return this.#exportSymbol;
  }

  public get exportTable(): Option.Option<SymbolTable<BoundSymbol>> {
    return this.#exports;
  }

  public readonly openExports = (): void => {
    this.#exports = Option.orElseSome(this.#exports, () => new SymbolTable<BoundSymbol>());
  };

  public readonly setValueDeclaration = (node: Node): void => {
    const existing = this.#valueDeclaration;
    if (Predicate.isUndefined(existing) || replacesValueDeclaration(existing, node)) {
      this.#valueDeclaration = node;
    }
  };

  public readonly addDeclaration = (node: Node, flags: number): void => {
    this.#flags = withFlags(this.#flags, flags);
    const declarations = this.#declarations ?? [];
    if (!declarations.includes(node)) {
      this.#declarations = [...declarations, node];
    }
    if (hasFlag(flags, EXPORT_TABLE_FLAGS)) {
      this.openExports();
    }
    if (hasFlag(flags, SymbolFlags.Value)) {
      this.setValueDeclaration(node);
    }
  };

  public readonly adoptedBy = (parent: BoundSymbol): void => {
    this.#parent ??= parent;
  };

  public readonly exportThrough = (symbol: BoundSymbol): void => {
    this.#exportSymbol = symbol;
  };
}

/**
 * Tells whether an existing symbol clashes with a declaration, letting a variable merge with a
 * JavaScript assignment.
 */
const conflicts = (found: BoundSymbol, declaration: SymbolDeclaration): boolean =>
  hasFlag(found.flags, declaration.excludes) &&
  !(
    hasFlag(declaration.includes, SymbolFlags.Variable) &&
    hasFlag(found.flags, SymbolFlags.Assignment)
  );

/**
 * Finds or creates the symbol for a name in a table, giving a detached symbol when the declaration
 * clashes.
 */
const symbolInTable = (
  table: SymbolTable<BoundSymbol>,
  name: string,
  declaration: SymbolDeclaration,
): BoundSymbol => {
  const found = table.entries.get(name);
  if (Predicate.isUndefined(found)) {
    const created = new BoundSymbol(EMPTY, name);
    table.add(created);
    return created;
  }
  if (conflicts(found, declaration)) {
    return new BoundSymbol(EMPTY, name);
  }
  return found;
};

/** Looks up an export of a symbol by name. */
export const exportOf: {
  (name: string): (owner: BoundSymbol) => Option.Option<BoundSymbol>;
  (owner: BoundSymbol, name: string): Option.Option<BoundSymbol>;
} = Fn.dual(DATA_FIRST_ARITY, (owner: BoundSymbol, name: string): Option.Option<BoundSymbol> =>
  Option.flatMap(Option.fromNullishOr(owner.exports), (table) =>
    Option.fromNullishOr(table.get(name)),
  ),
);

/**
 * Declares a node in its table, merging with an existing symbol when allowed, and records the
 * declaration and parent on the symbol.
 */
export const declareSymbol = (declaration: SymbolDeclaration): BoundSymbol => {
  const symbol: BoundSymbol = declaration.table.pipe(
    Option.zipWith(declaration.name, (table, name) => symbolInTable(table, name, declaration)),
    Option.getOrElse(() => new BoundSymbol(EMPTY, MISSING_NAME)),
  );
  symbol.addDeclaration(declaration.node, declaration.includes);
  if (Option.isSome(declaration.parent)) {
    symbol.adoptedBy(declaration.parent.value);
  }
  return symbol;
};
