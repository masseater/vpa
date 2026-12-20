import { Option, String as Str, Function as Fn } from "effect";

import { Messages, traceMessage } from "./messages.ts";
import type { ResolutionState } from "./resolution-types.ts";
import { indexFrom } from "./text-search.ts";

/** @hime5 vite-plus-adopt.package-names.data-first-arity */
const DATA_FIRST_ARITY = 2;

/** @hime5 vite-plus-adopt.package-names.package-name-parts */
export interface PackageNameParts {
  readonly packageName: string;
  readonly rest: string;
}

/** @hime5 vite-plus-adopt.package-names.next */
const NEXT = 1;

/** @hime5 vite-plus-adopt.package-names.start */
const START = 0;

/** @hime5 vite-plus-adopt.package-names.scope-separator */
const SCOPE_SEPARATOR = "__";

/** @hime5 vite-plus-adopt.package-names.scope-marker-length */
const SCOPE_MARKER_LENGTH = 1;

const packageNameEnd = (moduleName: string): Option.Option<number> => {
  const first = Str.indexOf("/")(moduleName);
  if (Str.startsWith("@")(moduleName)) {
    return first.pipe(Option.flatMap((index) => indexFrom(moduleName, "/", index + NEXT)));
  }
  return first;
};

export const parsePackageName = (moduleName: string): PackageNameParts =>
  Option.match(packageNameEnd(moduleName), {
    onNone: () => ({ packageName: moduleName, rest: "" }),
    onSome: (end) => ({
      packageName: Str.slice(START, end)(moduleName),
      rest: Str.slice(end + NEXT)(moduleName),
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

export const mangleScopedPackageNameWithTrace: {
  (state: ResolutionState): (packageName: string) => string;
  (packageName: string, state: ResolutionState): string;
} = Fn.dual(DATA_FIRST_ARITY, (packageName: string, state: ResolutionState): string => {
  const mangled = mangleScopedPackageName(packageName);
  if (mangled !== packageName) {
    traceMessage(state, Messages.scopedPackageDetected, mangled);
  }
  return mangled;
});
