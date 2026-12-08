import { Array as Arr, Option, Predicate, pipe } from "effect";
import { ScriptKind } from "tsrs/ast";
import type { Node, SourceFile } from "tsrs/ast";
import {
  isExportAssignment,
  isExportDeclaration,
  isExpressionStatement,
  isStringLiteral,
} from "tsrs/ast/is";
import { SymbolFlags } from "tsrs/sync";

import { createFileSymbol } from "./binder-cjs.ts";
import { FileBinding, declareExport } from "./binder-declarations.ts";
import type { SymbolFlagPair } from "./binder-declarations.ts";
import { bindJSDocTypeAliases } from "./binder-jsdoc.ts";
import { bindFileNodes } from "./binder-walk.ts";

/**
 * Directive prologue text that makes a script strict.
 * @hime5 vite-plus-adopt.binder.use-strict
 */
const USE_STRICT = "use strict";

/**
 * Symbol flags a JSON file's single export is declared with.
 * @hime5 vite-plus-adopt.binder.json-export
 */
const JSON_EXPORT: SymbolFlagPair = { includes: SymbolFlags.Property, excludes: SymbolFlags.All };

/**
 * Binding of each source file already bound, so a file is bound once and can be looked up later.
 * @hime5 vite-plus-adopt.binder.bindings
 */
const bindings = new WeakMap<SourceFile, FileBinding>();

/** Tells whether a source file is JavaScript, where JSDoc type aliases are bound too. */
const isJsFile = (file: SourceFile): boolean =>
  file.scriptKind === ScriptKind.JS || file.scriptKind === ScriptKind.JSX;

/** Tells whether a file has export declarations or an export assignment. */
const hasExportDeclarations = (file: SourceFile): boolean =>
  pipe(
    file.statements,
    Arr.some((statement) => isExportDeclaration(statement) || isExportAssignment(statement)),
  );

/** Text of a statement when it is a string expression, as prologue directives are. */
const directiveText = (statement: Node): Option.Option<string> =>
  Option.liftPredicate(statement, isExpressionStatement).pipe(
    Option.map((directive) => directive.expression),
    Option.filter(isStringLiteral),
    Option.map((literal) => literal.text),
  );

/** Tells whether the file's leading directives include "use strict". */
const hasUseStrictPrologue = (file: SourceFile): boolean =>
  pipe(
    file.statements,
    Arr.map(directiveText),
    Arr.takeWhile(Option.isSome),
    Arr.some((text) => Option.contains(text, USE_STRICT)),
  );

/**
 * Starts the binding of a file, deciding whether it is a module, strict and an ambient export
 * context.
 */
const createBinding = (file: SourceFile): FileBinding => {
  const isExternalModule =
    Predicate.isNotUndefined(file.externalModuleIndicator) && file.externalModuleIndicator !== true;
  return new FileBinding({
    file,
    isJs: isJsFile(file),
    exportContext: file.isDeclarationFile && !hasExportDeclarations(file),
    strict: isExternalModule || hasUseStrictPrologue(file),
    isExternalModule,
  });
};

/**
 * Gives modules and JSON files their file symbol, and declares a JSON file's content as its export.
 */
const declareFileSymbol = (binding: FileBinding): void => {
  const json = !binding.isExternalModule && binding.file.scriptKind === ScriptKind.JSON;
  if (binding.isExternalModule || json) {
    createFileSymbol(binding);
  }
  if (json) {
    declareExport(binding, binding.file, JSON_EXPORT);
  }
};

/** Property descriptor for a plain writable field, as the TypeScript AST expects. */
const writableValue = (value: unknown): PropertyDescriptor => ({
  value,
  writable: true,
  configurable: true,
  enumerable: true,
});

/**
 * Copies the bound symbol, locals and CommonJS indicator onto the source file where checker code
 * reads them.
 */
const exposeOnSourceFile = (binding: FileBinding): void => {
  Object.defineProperties(binding.file, {
    symbol: writableValue(binding.symbol),
    locals: writableValue(binding.locals.entries),
    commonJsModuleIndicator: writableValue(binding.commonJsModuleIndicator),
  });
};

/** Looks up the binding made for a source file, if it was bound. */
export const bindingOf = (file: SourceFile): Option.Option<FileBinding> =>
  Option.fromNullishOr(bindings.get(file));

/**
 * Binds a source file once: declares its symbol, binds its nodes and JSDoc aliases, and exposes the
 * result on the file.
 */
export const bindSourceFile = (file: SourceFile): void => {
  if (bindings.has(file)) {
    return;
  }
  const binding = createBinding(file);
  bindings.set(file, binding);
  declareFileSymbol(binding);
  const nodes = bindFileNodes(binding);
  if (binding.isJs) {
    bindJSDocTypeAliases(binding, nodes);
  }
  exposeOnSourceFile(binding);
};
