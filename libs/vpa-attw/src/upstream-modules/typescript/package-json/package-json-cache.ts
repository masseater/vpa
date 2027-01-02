import { Option } from "effect";

import { toPath } from "#/upstream-modules/typescript/paths/index.ts";
import type {
  PackageJsonCache,
  PackageJsonCacheEntry,
} from "#/upstream-modules/typescript/resolution/index.ts";

export const createPackageJsonCache = (): PackageJsonCache => {
  const entries = new Map<string, PackageJsonCacheEntry>();
  return {
    get: (packageJsonPath) => Option.fromNullishOr(entries.get(toPath(packageJsonPath))),
    set: (packageJsonPath, entry): void => {
      entries.set(toPath(packageJsonPath), entry);
    },
  };
};
