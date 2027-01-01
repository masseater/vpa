import { InternalSymbolName, ModifierFlags, ScriptKind, ScriptTarget, SyntaxKind } from "tsrs/ast";
import { ModuleKind, ModuleResolutionKind, SymbolFlags, TypeFlags } from "tsrs/sync";

import {
  escapeLeadingUnderscores,
  hasSyntacticModifier,
  unescapeLeadingUnderscores,
} from "./binder/index.ts";
import { RESOLUTION_VERSION } from "./package-json/index.ts";
import { fileFunctions } from "./typescript-files.ts";
import { nodeFunctions } from "./typescript-guards.ts";
import { pathFunctions } from "./typescript-paths.ts";

/** @hime5 vpa-attw.typescript.ts-namespace */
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
