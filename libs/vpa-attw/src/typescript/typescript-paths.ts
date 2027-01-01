import { DECLARATION_EXTENSION, JSON_EXTENSION, SCRIPT_EXTENSION } from "@r_masseater/glossary";
import { Option } from "effect";

import { getTypesPackageName, unmangleScopedPackageName } from "./package-json/index.ts";
import {
  combinePaths,
  comparePathsCaseInsensitive,
  ensureTrailingDirectorySeparator,
  forEachAncestorDirectory as forEachAncestor,
  pathIsRelative,
} from "./paths/index.ts";
import {
  hasJSFileExtension,
  hasTSFileExtension,
  isDeclarationFileName,
} from "./resolution/index.ts";

const forEachAncestorDirectory = <Found>(
  directory: string,
  visit: (ancestor: string) => Found | undefined,
): Found | undefined =>
  Option.getOrUndefined(
    forEachAncestor(directory, (ancestor) => Option.fromUndefinedOr(visit(ancestor))),
  );

/** @hime5 vpa-attw.typescript-paths.path-functions */
export const pathFunctions = {
  Extension: {
    Ts: SCRIPT_EXTENSION.ts,
    Tsx: SCRIPT_EXTENSION.tsx,
    Mts: SCRIPT_EXTENSION.mts,
    Cts: SCRIPT_EXTENSION.cts,
    Js: SCRIPT_EXTENSION.js,
    Jsx: SCRIPT_EXTENSION.jsx,
    Mjs: SCRIPT_EXTENSION.mjs,
    Cjs: SCRIPT_EXTENSION.cjs,
    Dts: DECLARATION_EXTENSION.ts,
    Dmts: DECLARATION_EXTENSION.mts,
    Dcts: DECLARATION_EXTENSION.cts,
    Json: JSON_EXTENSION,
    TsBuildInfo: ".tsbuildinfo",
  },
  combinePaths,
  comparePathsCaseInsensitive,
  ensureTrailingDirectorySeparator,
  forEachAncestorDirectory,
  getTypesPackageName,
  hasJSFileExtension,
  hasTSFileExtension,
  isDeclarationFileName,
  pathIsRelative,
  unmangleScopedPackageName,
};
