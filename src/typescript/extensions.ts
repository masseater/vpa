import { Array as Arr, Option, pipe, String as Str, Function as Fn } from "effect";

import type { Dual2 } from "#/dual.ts";

import { getBaseFileName } from "./paths.ts";

/**
 * Argument count at which the dual helpers are called data-first rather than curried.
 * @hime5 vite-plus-adopt.extensions.data-first-arity
 */
const DATA_FIRST_ARITY = 2;

/**
 * File suffixes the TypeScript compiler recognizes, ported from its own table.
 * @hime5 vite-plus-adopt.extensions.extension
 */
export const Extension = {
  Ts: ".ts",
  Tsx: ".tsx",
  Dts: ".d.ts",
  Js: ".js",
  Jsx: ".jsx",
  Json: ".json",
  TsBuildInfo: ".tsbuildinfo",
  Mjs: ".mjs",
  Mts: ".mts",
  Dmts: ".d.mts",
  Cjs: ".cjs",
  Cts: ".cts",
  Dcts: ".d.cts",
} as const;

/**
 * Kinds of source file a module can resolve to, keyed by themselves, so the resolver names a kind rather than spelling it.
 * @hime5 vite-plus-adopt.extensions.extension-kind-by-name
 */
export const EXTENSION_KIND = {
  TypeScript: "TypeScript",
  JavaScript: "JavaScript",
  Declaration: "Declaration",
  Json: "Json",
} as const;

/**
 * Every family of files a module resolution may accept, in the canonical order used to normalize
 * and print sets of them.
 * @hime5 vite-plus-adopt.extensions.kind-order
 */
const EXTENSION_KIND_ORDER = [
  EXTENSION_KIND.TypeScript,
  EXTENSION_KIND.JavaScript,
  EXTENSION_KIND.Declaration,
  EXTENSION_KIND.Json,
] as const;

/** Families of files a module resolution may accept. */
export type ExtensionKind = (typeof EXTENSION_KIND_ORDER)[number];

/** Set of file families a resolution step accepts, kept in canonical order. */
export type Extensions = readonly ExtensionKind[];

/**
 * Human-readable label of each file family for messages.
 * @hime5 vite-plus-adopt.extensions.kind-names
 */
const EXTENSION_KIND_NAMES: Readonly<Record<ExtensionKind, string>> = {
  TypeScript: "TypeScript",
  JavaScript: "JavaScript",
  Declaration: "Declaration",
  Json: "JSON",
};

/** Builds a family set from the given kinds in canonical order. */
export const extensionsOf = (...kinds: readonly ExtensionKind[]): Extensions =>
  pipe(
    EXTENSION_KIND_ORDER,
    Arr.filter((kind) => kinds.includes(kind)),
  );

/**
 * Families tried first when resolving, TypeScript sources and declarations.
 * @hime5 vite-plus-adopt.extensions.priority-kinds
 */
export const PRIORITY_KINDS: Extensions = extensionsOf("TypeScript", "Declaration");

/** Keeps the file families present in both sets. */
export const intersectExtensions: Dual2<Extensions, Extensions, Extensions> = Arr.intersection;

/** Removes the families of a second set from a first one. */
export const subtractExtensions: Dual2<Extensions, Extensions, Extensions> = Arr.difference;

/** Joins the labels of a family set into a comma-separated phrase for messages. */
export const formatExtensions = (extensions: Extensions): string =>
  pipe(
    extensions,
    Arr.map((kind) => EXTENSION_KIND_NAMES[kind]),
    Arr.join(", "),
  );

/**
 * Suffixes of every TypeScript source and declaration file.
 * @hime5 vite-plus-adopt.extensions.supported-ts
 */
const SUPPORTED_TS: readonly string[] = [
  Extension.Ts,
  Extension.Tsx,
  Extension.Dts,
  Extension.Cts,
  Extension.Dcts,
  Extension.Mts,
  Extension.Dmts,
];

/**
 * Suffixes of every JavaScript source file.
 * @hime5 vite-plus-adopt.extensions.supported-js
 */
const SUPPORTED_JS: readonly string[] = [Extension.Js, Extension.Jsx, Extension.Mjs, Extension.Cjs];

/**
 * Suffixes of TypeScript declaration files.
 * @hime5 vite-plus-adopt.extensions.supported-declaration
 */
const SUPPORTED_DECLARATION: readonly string[] = [Extension.Dts, Extension.Dcts, Extension.Dmts];

/**
 * Suffixes of TypeScript files that carry code rather than only declarations.
 * @hime5 vite-plus-adopt.extensions.supported-ts-implementation
 */
const SUPPORTED_TS_IMPLEMENTATION: readonly string[] = [
  Extension.Ts,
  Extension.Cts,
  Extension.Mts,
  Extension.Tsx,
];

/**
 * TypeScript suffixes in matching order, longest declaration forms first so .d.ts wins over .ts.
 * @hime5 vite-plus-adopt.extensions.extractable-ts
 */
const EXTRACTABLE_TS: readonly string[] = [
  Extension.Dts,
  Extension.Dcts,
  Extension.Dmts,
  Extension.Cts,
  Extension.Mts,
  Extension.Ts,
  Extension.Tsx,
];

/**
 * Every known suffix in matching order, used to strip or read a file's extension.
 * @hime5 vite-plus-adopt.extensions.removable
 */
const REMOVABLE: readonly string[] = [
  Extension.Dts,
  Extension.Dmts,
  Extension.Dcts,
  Extension.Mjs,
  Extension.Mts,
  Extension.Cjs,
  Extension.Cts,
  Extension.Ts,
  Extension.Js,
  Extension.Tsx,
  Extension.Jsx,
  Extension.Json,
];

/**
 * Start index when slicing the suffix off a path.
 * @hime5 vite-plus-adopt.extensions.zero
 */
const ZERO = 0;

/** Tells whether a path ends with a suffix and has a name before it. */
const fileExtensionIs = (path: string, extension: string): boolean =>
  path.length > extension.length && Str.endsWith(extension)(path);

/** Tells whether a path ends with any of the given suffixes. */
export const fileExtensionIsOneOf: {
  (extensions: readonly string[]): (path: string) => boolean;
  (path: string, extensions: readonly string[]): boolean;
} = Fn.dual(DATA_FIRST_ARITY, (path: string, extensions: readonly string[]): boolean =>
  pipe(
    extensions,
    Arr.some((extension) => fileExtensionIs(path, extension)),
  ),
);

/** Finds the first suffix from an ordered list that a path ends with. */
const findExtension = (path: string, extensions: readonly string[]): Option.Option<string> =>
  Arr.findFirst(extensions, (extension) => fileExtensionIs(path, extension));

/** Tells whether a file is a TypeScript source or declaration. */
export const hasTSFileExtension = (fileName: string): boolean =>
  fileExtensionIsOneOf(fileName, SUPPORTED_TS);

/** Tells whether a file is a JavaScript source. */
export const hasJSFileExtension = (fileName: string): boolean =>
  fileExtensionIsOneOf(fileName, SUPPORTED_JS);

/**
 * Marker inside a name such as foo.d.css.ts that makes a declaration for an arbitrary file type.
 * @hime5 vite-plus-adopt.extensions.arbitrary-declaration
 */
const ARBITRARY_DECLARATION = ".d.";

/**
 * Finds the declaration suffix of a file, including arbitrary-extension declarations, or nothing
 * for other files.
 */
const getDeclarationFileExtension = (fileName: string): Option.Option<string> =>
  Arr.findFirst(SUPPORTED_DECLARATION, (extension) => Str.endsWith(extension)(fileName)).pipe(
    Option.orElse(() =>
      Option.liftPredicate(fileName, (name) => fileExtensionIs(name, Extension.Ts)).pipe(
        Option.flatMap((name) =>
          Str.lastIndexOf(ARBITRARY_DECLARATION)(getBaseFileName(name)).pipe(
            Option.map((index) =>
              Str.slice(name.length - getBaseFileName(name).length + index)(name),
            ),
          ),
        ),
      ),
    ),
  );

/** Tells whether a file holds only type declarations. */
export const isDeclarationFileName = (fileName: string): boolean =>
  Option.isSome(getDeclarationFileExtension(fileName));

/** Gives everything from the last dot of a file's base name, or an empty string without one. */
export const getAnyExtensionFromPath = (path: string): string => {
  const base = getBaseFileName(path);
  return Str.lastIndexOf(".")(base).pipe(
    Option.match({ onNone: () => "", onSome: (index) => Str.slice(index)(base) }),
  );
};

/** Strips a known suffix from a path, leaving other paths as they are. */
export const removeFileExtension = (path: string): string =>
  findExtension(path, REMOVABLE).pipe(
    Option.match({
      onNone: () => path,
      onSome: (extension) => Str.slice(ZERO, path.length - extension.length)(path),
    }),
  );

/** Finds the known suffix a path ends with, if any. */
export const tryGetExtensionFromPath = (path: string): Option.Option<string> =>
  findExtension(path, REMOVABLE);

/** Finds the TypeScript suffix a file name ends with, if any. */
export const tryExtractTSExtension = (fileName: string): Option.Option<string> =>
  findExtension(fileName, EXTRACTABLE_TS);

/** Tells whether a package.json entry point is a TypeScript file the accepted families allow. */
export const isTSFileExtensionForPackageField: {
  (candidate: string): (extensions: Extensions) => boolean;
  (extensions: Extensions, candidate: string): boolean;
} = Fn.dual(
  DATA_FIRST_ARITY,
  (extensions: Extensions, candidate: string): boolean =>
    (extensions.includes("TypeScript") &&
      fileExtensionIsOneOf(candidate, SUPPORTED_TS_IMPLEMENTATION)) ||
    (extensions.includes("Declaration") && fileExtensionIsOneOf(candidate, SUPPORTED_DECLARATION)),
);

/**
 * Suffixes that belong to each file family.
 * @hime5 vite-plus-adopt.extensions.for-kind
 */
const EXTENSIONS_FOR_KIND: Readonly<Record<ExtensionKind, readonly string[]>> = {
  TypeScript: [Extension.Ts, Extension.Tsx, Extension.Mts, Extension.Cts],
  JavaScript: [Extension.Js, Extension.Jsx, Extension.Mjs, Extension.Cjs],
  Declaration: [Extension.Dts, Extension.Dmts, Extension.Dcts],
  Json: [Extension.Json],
};

/** Tells whether a suffix belongs to one of the accepted file families. */
export const extensionIsOk: {
  (extension: string): (extensions: Extensions) => boolean;
  (extensions: Extensions, extension: string): boolean;
} = Fn.dual(DATA_FIRST_ARITY, (extensions: Extensions, extension: string): boolean =>
  pipe(
    EXTENSION_KIND_ORDER,
    Arr.some((kind) => extensions.includes(kind) && EXTENSIONS_FOR_KIND[kind].includes(extension)),
  ),
);
