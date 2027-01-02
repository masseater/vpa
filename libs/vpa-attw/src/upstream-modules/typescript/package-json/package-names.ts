import { Option, String as Str } from "effect";

import { dual2 } from "#/upstream-modules/typescript/dual.ts";
import { indexFrom } from "#/upstream-modules/typescript/paths/index.ts";
import { Messages, traceMessage } from "#/upstream-modules/typescript/resolution/index.ts";
import type { ResolutionState } from "#/upstream-modules/typescript/resolution/index.ts";

/** @hime5 vpa-attw.package-names.package-name-parts */
export interface PackageNameParts {
  readonly packageName: string;
  readonly rest: string;
}

/** @hime5 vpa-attw.package-names.separator-width */
const SEPARATOR_WIDTH = 1;

/** @hime5 vpa-attw.package-names.start */
const START = 0;

/** @hime5 vpa-attw.package-names.scope-separator */
const SCOPE_SEPARATOR = "__";

/** @hime5 vpa-attw.package-names.scope-marker-length */
const SCOPE_MARKER_LENGTH = 1;

const packageNameEnd = (moduleName: string): Option.Option<number> => {
  const first = Str.indexOf("/")(moduleName);
  if (Str.startsWith("@")(moduleName)) {
    return first.pipe(
      Option.flatMap((index) => indexFrom(moduleName, "/", index + SEPARATOR_WIDTH)),
    );
  }
  return first;
};

export const parsePackageName = (moduleName: string): PackageNameParts =>
  Option.match(packageNameEnd(moduleName), {
    onNone: () => ({ packageName: moduleName, rest: "" }),
    onSome: (end) => ({
      packageName: Str.slice(START, end)(moduleName),
      rest: Str.slice(end + SEPARATOR_WIDTH)(moduleName),
    }),
  });

const rewrittenWhen =
  (applies: (name: string) => boolean, rewrite: (name: string) => string) =>
  (name: string): string =>
    Option.match(Option.liftPredicate(name, applies), { onNone: () => name, onSome: rewrite });

const isScopedWithSlash = (name: string): boolean =>
  Str.startsWith("@")(name) && Str.includes("/")(name);

export const mangleScopedPackageName = rewrittenWhen(isScopedWithSlash, (name) =>
  Str.slice(SCOPE_MARKER_LENGTH)(Str.replace("/", SCOPE_SEPARATOR)(name)),
);

export const unmangleScopedPackageName = rewrittenWhen(
  Str.includes(SCOPE_SEPARATOR),
  (name) => `@${Str.replace(SCOPE_SEPARATOR, "/")(name)}`,
);

export const getTypesPackageName = (packageName: string): string =>
  `@types/${mangleScopedPackageName(packageName)}`;

export const mangleScopedPackageNameWithTrace = dual2(
  (packageName: string, state: ResolutionState): string => {
    const mangled = mangleScopedPackageName(packageName);
    if (mangled !== packageName) {
      traceMessage(state, Messages.scopedPackageDetected, mangled);
    }
    return mangled;
  },
);
