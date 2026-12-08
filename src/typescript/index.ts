import { InternalSymbolName, ModifierFlags, ScriptKind, ScriptTarget, SyntaxKind } from "tsrs/ast";
import { ModuleKind, ModuleResolutionKind, SymbolFlags, TypeFlags } from "tsrs/sync";

import { hasSyntacticModifier } from "./binder-names.ts";
import { escapeLeadingUnderscores, unescapeLeadingUnderscores } from "./binder-symbols.ts";
import { RESOLUTION_VERSION } from "./types-versions.ts";
import { fileFunctions } from "./typescript-files.ts";
import { nodeFunctions } from "./typescript-guards.ts";
import { pathFunctions } from "./typescript-paths.ts";

/**
 * Subset of the TypeScript compiler API, backed by tsrs, that the vendored adopt code calls in
 * place of the typescript package.
 * @hime5 vite-plus-adopt.typescript.ts-namespace
 */
export const ts = {
  ...fileFunctions,
  ...nodeFunctions,
  ...pathFunctions,
  InternalSymbolName,
  ModifierFlags,
  ModuleKind,
  ModuleResolutionKind,
  ScriptKind,
  ScriptTarget,
  SymbolFlags,
  SyntaxKind,
  TypeFlags,
  escapeLeadingUnderscores,
  hasSyntacticModifier,
  unescapeLeadingUnderscores,
  version: RESOLUTION_VERSION,
};
