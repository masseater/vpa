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
import type { Declared, SymbolFlagPair } from "./binder-declarations.ts";
import { bindJSDocTypeAliases } from "./binder-jsdoc.ts";
import { bindFileNodes } from "./binder-walk.ts";

/** @hime5 vpa-attw.binder.use-strict */
const USE_STRICT = "use strict";

/** @hime5 vpa-attw.binder.json-export */
const JSON_EXPORT: SymbolFlagPair = { includes: SymbolFlags.Property, excludes: SymbolFlags.All };

/** @hime5 vpa-attw.binder.bindings */
const bindings = new WeakMap<SourceFile, FileBinding>();

const isJsFile = (file: SourceFile): boolean =>
  file.scriptKind === ScriptKind.JS || file.scriptKind === ScriptKind.JSX;

const hasExportDeclarations = (file: SourceFile): boolean =>
  pipe(
    file.statements,
    Arr.some((statement) => isExportDeclaration(statement) || isExportAssignment(statement)),
  );

const directiveText = (statement: Node): Option.Option<string> =>
  Option.liftPredicate(statement, isExpressionStatement).pipe(
    Option.map((directive) => directive.expression),
    Option.filter(isStringLiteral),
    Option.map((literal) => literal.text),
  );

const hasUseStrictPrologue = (file: SourceFile): boolean =>
  pipe(
    file.statements,
    Arr.map(directiveText),
    Arr.takeWhile(Option.isSome),
    Arr.some((text) => Option.contains(text, USE_STRICT)),
  );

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

const declareFileSymbol = (binding: FileBinding): Declared => {
  const json = !binding.isExternalModule && binding.file.scriptKind === ScriptKind.JSON;
  if (binding.isExternalModule || json) {
    createFileSymbol(binding);
  }
  if (json) {
    return Option.some(declareExport(binding, binding.file, JSON_EXPORT));
  }
  return Option.fromUndefinedOr(binding.symbol);
};

const writableValue = (value: unknown): PropertyDescriptor => ({
  value,
  writable: true,
  configurable: true,
  enumerable: true,
});

const bindNodes = (binding: FileBinding): readonly Node[] => {
  const nodes = bindFileNodes(binding);
  if (binding.isJs) {
    bindJSDocTypeAliases(binding, nodes);
  }
  return nodes;
};

const exposeOnSourceFile = (binding: FileBinding): SourceFile =>
  Object.defineProperties(binding.file, {
    symbol: writableValue(binding.symbol),
    locals: writableValue(binding.locals.entries),
    commonJsModuleIndicator: writableValue(binding.commonJsModuleIndicator),
  });

export const bindingOf = (file: SourceFile): Option.Option<FileBinding> =>
  Option.fromNullishOr(bindings.get(file));

export const bindSourceFile = (file: SourceFile): FileBinding => {
  const bound = bindings.get(file);
  if (Predicate.isNotUndefined(bound)) {
    return bound;
  }
  const binding = createBinding(file);
  bindings.set(file, binding);
  declareFileSymbol(binding);
  bindNodes(binding);
  exposeOnSourceFile(binding);
  return binding;
};
