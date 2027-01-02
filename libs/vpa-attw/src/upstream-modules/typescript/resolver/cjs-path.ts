import { dual2 } from "#/upstream-modules/typescript/dual.ts";
import {
  combinePaths,
  ensureTrailingDirectorySeparator,
  getPathComponents,
  normalizePath,
} from "#/upstream-modules/typescript/paths/index.ts";

/** @hime5 vpa-attw.cjs-path.file-name-at */
const FILE_NAME_AT = -1;

export const normalizePathForCJSResolution = dual2(
  (
    containingDirectory: string,
    moduleName: string,
  ): { readonly path: string; readonly parts: readonly string[] } => {
    const combined = combinePaths(containingDirectory, moduleName);
    const parts = getPathComponents(combined);
    const last = parts.at(FILE_NAME_AT) ?? "";
    const normalized = normalizePath(combined);
    if (last === "." || last === "..") {
      return { path: ensureTrailingDirectorySeparator(normalized), parts };
    }
    return { path: normalized, parts };
  },
);
