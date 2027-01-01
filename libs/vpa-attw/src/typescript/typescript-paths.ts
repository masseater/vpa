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
  Extension,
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
