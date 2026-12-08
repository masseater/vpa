import { Option, Predicate, Function as Fn } from "effect";
import { ModifierFlags } from "tsrs/ast";
import type { Node, SourceFile } from "tsrs/ast";
import {
  isExportSpecifier,
  isImportEqualsDeclaration,
  isJSDocCallbackTag,
  isJSDocTypedefTag,
} from "tsrs/ast/is";
import { SymbolFlags } from "tsrs/sync";

import { dual3 } from "#/dual.ts";

import {
  declarationName,
  hasExportModifier,
  hasSyntacticModifier,
  isAmbientModule,
} from "./binder-names.ts";
import { SymbolTable } from "./binder-symbol-table.ts";
import { declareSymbol } from "./binder-symbols.ts";
import type { BoundSymbol } from "./binder-symbols.ts";
import { nameText } from "./binder-syntax.ts";
import { hasFlag } from "./flags.ts";

/**
 * Argument count at which the dual declaring function is called with the file binding first instead
 * of curried.
 * @hime5 vite-plus-adopt.binder-declarations.data-first-arity
 */
const DATA_FIRST_ARITY = 2;

/**
 * Facts about a source file fixed before binding starts: whether it is JavaScript, strict, an
 * external module, or an export context.
 */
export interface FileFacts {
  readonly file: SourceFile;
  readonly isJs: boolean;
  readonly exportContext: boolean;
  readonly strict: boolean;
  readonly isExternalModule: boolean;
}

export class FileBinding implements FileFacts {
  public readonly file: SourceFile;

  public readonly locals = new SymbolTable<BoundSymbol>();

  public readonly isJs: boolean;

  public readonly exportContext: boolean;

  public readonly strict: boolean;

  public readonly isExternalModule: boolean;

  #symbol: BoundSymbol | undefined;

  #commonJsModuleIndicator: Node | undefined;

  public constructor(facts: FileFacts) {
    this.file = facts.file;
    this.isJs = facts.isJs;
    this.exportContext = facts.exportContext;
    this.strict = facts.strict;
    this.isExternalModule = facts.isExternalModule;
  }

  public get symbol(): BoundSymbol | undefined {
    return this.#symbol;
  }

  public get commonJsModuleIndicator(): Node | undefined {
    return this.#commonJsModuleIndicator;
  }

  public readonly attach = (symbol: BoundSymbol): void => {
    this.#symbol = symbol;
  };

  public readonly markCommonJs = (node: Node): void => {
    this.#commonJsModuleIndicator = node;
  };
}

/**
 * Whether the current container and block scope are the source file, which decides if a declaration
 * is file-level.
 */
export interface Scope {
  readonly containerIsFile: boolean;
  readonly blockIsFile: boolean;
}

/**
 * Symbol table a declaration goes into and the symbol that owns it, either of which may be absent.
 */
export interface DeclarationTarget {
  readonly table: Option.Option<SymbolTable<BoundSymbol>>;
  readonly parent: Option.Option<BoundSymbol>;
}

/** Flags a declared symbol gains and the flags of existing symbols it conflicts with. */
export interface SymbolFlagPair {
  readonly includes: number;
  readonly excludes: number;
}

/** A node to declare, where it goes, and its symbol flags. */
export interface DeclareRequest {
  readonly target: DeclarationTarget;
  readonly node: Node;
  readonly flags: SymbolFlagPair;
}

/**
 * Symbol name under which a default export is declared.
 * @hime5 vite-plus-adopt.binder-declarations.default-export-name
 */
const DEFAULT_NAME = "default";

/** Targets the export table of an owning symbol. */
export const exportsOf = (owner: Option.Option<BoundSymbol>): DeclarationTarget => ({
  table: owner.pipe(Option.flatMap((symbol: BoundSymbol) => symbol.exportTable)),
  parent: owner,
});

/** Targets the export table of the file's own module symbol. */
const fileExports = (binding: FileBinding): DeclarationTarget =>
  exportsOf(Option.fromNullishOr(binding.symbol));

/** Targets the local symbol table of the file, without an owning symbol. */
const fileLocals = (binding: FileBinding): DeclarationTarget => ({
  table: Option.some(binding.locals),
  parent: Option.none(),
});

/** Recognizes an export specifier that exports under the name `default`. */
const isExportSpecifierNamedDefault = (node: Node): boolean =>
  isExportSpecifier(node) && Option.contains(nameText(node.name), DEFAULT_NAME);

/** Tells whether a declaration into an export table is the module's default export. */
const isDefaultExport = (request: DeclareRequest): boolean =>
  Option.isSome(request.target.parent) &&
  (hasSyntacticModifier(request.node, ModifierFlags.Default) ||
    isExportSpecifierNamedDefault(request.node));

/**
 * Adds a symbol for a node to its target table, naming it `default` when it is a default export.
 */
export const declare: {
  (request: DeclareRequest): (binding: FileBinding) => BoundSymbol;
  (binding: FileBinding, request: DeclareRequest): BoundSymbol;
} = Fn.dual(DATA_FIRST_ARITY, (binding: FileBinding, request: DeclareRequest): BoundSymbol => {
  const name = Option.orElse(
    Option.liftPredicate(DEFAULT_NAME, () => isDefaultExport(request)),
    () => declarationName(request.node, binding.isJs),
  );
  return declareSymbol({
    table: request.target.table,
    parent: request.target.parent,
    node: request.node,
    name,
    includes: request.flags.includes,
    excludes: request.flags.excludes,
  });
});

/** Declares a node in the file's local symbol table. */
const declareLocal = (binding: FileBinding, node: Node, flags: SymbolFlagPair): BoundSymbol =>
  declare(binding, { target: fileLocals(binding), node, flags });

/** Declares a node in the file module's export table. */
export const declareExport = dual3(
  (binding: FileBinding, node: Node, flags: SymbolFlagPair): BoundSymbol =>
    declare(binding, { target: fileExports(binding), node, flags }),
);

/** Recognizes a named JSDoc typedef or callback tag, which is exported implicitly. */
const isJSDocTypeAliasWithName = (node: Node): boolean =>
  (isJSDocTypedefTag(node) || isJSDocCallbackTag(node)) && Predicate.isNotUndefined(node.name);

/** Tells whether a declaration is exported by an export modifier or as a named JSDoc type alias. */
const isExportedMember = (node: Node): boolean =>
  hasExportModifier(node) || isJSDocTypeAliasWithName(node);

/** Function that declares a node with given flags in a file binding. */
type Declarer = (binding: FileBinding, node: Node, flags: SymbolFlagPair) => BoundSymbol;

/** Declares a node through the exported path when it is exported and as a local otherwise. */
const declareWhen =
  (binding: FileBinding, node: Node, flags: SymbolFlagPair) =>
  (exported: boolean, declareExported: Declarer): BoundSymbol => {
    if (exported) {
      return declareExported(binding, node, flags);
    }
    return declareLocal(binding, node, flags);
  };

/**
 * Flags of the local twin of an exported declaration, keeping only the export-value marker when the
 * symbol is a value.
 */
const localExportFlags = (flags: SymbolFlagPair): SymbolFlagPair => ({
  includes: Number(hasFlag(flags.includes, SymbolFlags.Value)) * SymbolFlags.ExportValue,
  excludes: flags.excludes,
});

/**
 * Declares an exported declaration as a local that exports through its export symbol, or only as an
 * export when it is an anonymous default.
 */
const declareExportedMember = (
  binding: FileBinding,
  node: Node,
  flags: SymbolFlagPair,
): BoundSymbol => {
  if (
    hasSyntacticModifier(node, ModifierFlags.Default) &&
    Option.isNone(declarationName(node, binding.isJs))
  ) {
    return declareExport(binding, node, flags);
  }
  const local = declareLocal(binding, node, localExportFlags(flags));
  local.exportThrough(declareExport(binding, node, flags));
  return local;
};

/**
 * Tells whether a non-alias declaration is exported, either explicitly or because the file is an
 * export context.
 */
const isExportedDeclaration = (binding: FileBinding, node: Node): boolean =>
  !isAmbientModule(node) && (isExportedMember(node) || binding.exportContext);

/**
 * Tells whether an alias declaration is exported, as an export specifier or an exported
 * import-equals.
 */
const isExportedAlias = (node: Node): boolean =>
  isExportSpecifier(node) || (isImportEqualsDeclaration(node) && isExportedMember(node));

/**
 * Declares a top-level member of a module, choosing between export and local paths for aliases and
 * other declarations.
 */
const declareModuleMember = (
  binding: FileBinding,
  node: Node,
  flags: SymbolFlagPair,
): BoundSymbol => {
  if (hasFlag(flags.includes, SymbolFlags.Alias)) {
    return declareWhen(binding, node, flags)(isExportedAlias(node), declareExport);
  }
  return declareWhen(
    binding,
    node,
    flags,
  )(isExportedDeclaration(binding, node), declareExportedMember);
};

/**
 * Declares a container-level member of the file, as a module member in modules and as a local in
 * scripts.
 */
export const declareSourceFileMember = dual3(
  (binding: FileBinding, node: Node, flags: SymbolFlagPair): BoundSymbol => {
    if (binding.isExternalModule) {
      return declareModuleMember(binding, node, flags);
    }
    return declareLocal(binding, node, flags);
  },
);

/** Declares a block-scoped member of the file, treating CommonJS files like modules. */
export const declareBlockScoped = dual3(
  (binding: FileBinding, node: Node, flags: SymbolFlagPair): BoundSymbol => {
    if (binding.isExternalModule || Predicate.isNotUndefined(binding.commonJsModuleIndicator)) {
      return declareModuleMember(binding, node, flags);
    }
    return declareLocal(binding, node, flags);
  },
);

/**
 * Symbol flags of an import or export alias declaration.
 * @hime5 vite-plus-adopt.binder-declarations.alias-flags
 */
export const ALIAS: SymbolFlagPair = {
  includes: SymbolFlags.Alias,
  excludes: SymbolFlags.AliasExcludes,
};

/** Binds one kind of node in a file, given the scope it appears in. */
export type FlagBinder<Bound extends Node> = (
  binding: FileBinding,
  node: Bound,
  scope: Scope,
) => void;

/** Binds a node with given flags when its container is the source file. */
export const inContainer =
  (flags: SymbolFlagPair): FlagBinder<Node> =>
  (binding, node, scope) => {
    if (scope.containerIsFile) {
      declareSourceFileMember(binding, node, flags);
    }
  };

/** Binds a node with given flags when its block scope is the source file. */
export const inBlock =
  (flags: SymbolFlagPair): FlagBinder<Node> =>
  (binding, node, scope) => {
    if (scope.blockIsFile) {
      declareBlockScoped(binding, node, flags);
    }
  };
