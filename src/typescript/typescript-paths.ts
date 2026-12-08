import { Option } from "effect";

import {
  Extension,
  hasJSFileExtension,
  hasTSFileExtension,
  isDeclarationFileName,
} from "./extensions.ts";
import { getTypesPackageName, unmangleScopedPackageName } from "./package-names.ts";
import { comparePathsCaseInsensitive } from "./path-compare.ts";
import {
  combinePaths,
  ensureTrailingDirectorySeparator,
  forEachAncestorDirectory as forEachAncestor,
  pathIsRelative,
} from "./paths.ts";

/**
 * Visits a directory and its ancestors until the visitor finds something, returning undefined like
 * the TypeScript API.
 */
const forEachAncestorDirectory = <Found>(
  directory: string,
  visit: (ancestor: string) => Found | undefined,
): Found | undefined =>
  Option.getOrUndefined(
    forEachAncestor(directory, (ancestor) => Option.fromUndefinedOr(visit(ancestor))),
  );

/**
 * Path and extension helpers that stand in for the TypeScript compiler API in adopted code.
 * @hime5 vite-plus-adopt.typescript-paths.path-functions
 */
export const pathFunctions = {
  Extension,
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
