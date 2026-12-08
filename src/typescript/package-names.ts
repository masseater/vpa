import { Option, String as Str, Function as Fn } from "effect";

import { Messages, traceMessage } from "./messages.ts";
import type { ResolutionState } from "./resolution-types.ts";
import { indexFrom } from "./text-search.ts";

/**
 * Argument count at which the traced mangler is called with the package name first rather than
 * curried.
 * @hime5 vite-plus-adopt.package-names.data-first-arity
 */
const DATA_FIRST_ARITY = 2;

/** A module specifier split into its package and the subpath after it. */
export interface PackageNameParts {
  readonly packageName: string;
  readonly rest: string;
}

/**
 * Offset of the character after a separator.
 * @hime5 vite-plus-adopt.package-names.next
 */
const NEXT = 1;

/**
 * Index of the first character of a specifier.
 * @hime5 vite-plus-adopt.package-names.start
 */
const START = 0;

/**
 * Double underscore that replaces the slash of a scoped package in its @types name, as in
 * babel__core.
 * @hime5 vite-plus-adopt.package-names.scope-separator
 */
const SCOPE_SEPARATOR = "__";

/**
 * Length of the leading "@" dropped when a scoped package name is mangled.
 * @hime5 vite-plus-adopt.package-names.scope-marker-length
 */
const SCOPE_MARKER_LENGTH = 1;

/**
 * Finds where the package part of a specifier ends, skipping the scope's slash for scoped packages.
 */
const packageNameEnd = (moduleName: string): Option.Option<number> => {
  const first = Str.indexOf("/")(moduleName);
  if (Str.startsWith("@")(moduleName)) {
    return first.pipe(Option.flatMap((index) => indexFrom(moduleName, "/", index + NEXT)));
  }
  return first;
};

/** Splits a bare import specifier into its package and the subpath inside it. */
export const parsePackageName = (moduleName: string): PackageNameParts =>
  Option.match(packageNameEnd(moduleName), {
    onNone: () => ({ packageName: moduleName, rest: "" }),
    onSome: (end) => ({
      packageName: Str.slice(START, end)(moduleName),
      rest: Str.slice(end + NEXT)(moduleName),
    }),
  });

/**
 * Builds a name rewrite that applies only to names matching a predicate and leaves others
 * unchanged.
 */
const rewrittenWhen =
  (applies: (name: string) => boolean, rewrite: (name: string) => string) =>
  (name: string): string =>
    Option.match(Option.liftPredicate(name, applies), { onNone: () => name, onSome: rewrite });

/** Tells whether a name is a scoped package such as @scope/name. */
const isScopedWithSlash = (name: string): boolean =>
  Str.startsWith("@")(name) && Str.includes("/")(name);

/**
 * Turns a scoped package into the flat form DefinitelyTyped uses, as @babel/core becomes
 * babel__core.
 */
export const mangleScopedPackageName = rewrittenWhen(isScopedWithSlash, (name) =>
  Str.slice(SCOPE_MARKER_LENGTH)(Str.replace("/", SCOPE_SEPARATOR)(name)),
);

/** Restores a DefinitelyTyped flat name such as babel__core to its scoped package @babel/core. */
export const unmangleScopedPackageName = rewrittenWhen(
  Str.includes(SCOPE_SEPARATOR),
  (name) => `@${Str.replace(SCOPE_SEPARATOR, "/")(name)}`,
);

/** Name of the DefinitelyTyped package that holds the types of a package. */
export const getTypesPackageName = (packageName: string): string =>
  `@types/${mangleScopedPackageName(packageName)}`;

/**
 * Mangles a scoped package for an @types lookup and records in the resolution trace that a scope
 * was detected.
 */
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
