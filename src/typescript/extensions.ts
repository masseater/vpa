import { Array as Arr, Option, pipe, String as Str, Function as Fn } from "effect";

import type { Dual2 } from "#/dual.ts";

import { getBaseFileName } from "./paths.ts";

/** @hime5 vite-plus-adopt.extensions.data-first-arity Argument count at which the dual helpers are called data-first rather than curried. */
const DATA_FIRST_ARITY = 2;

/** @hime5 vite-plus-adopt.extensions.extension File suffixes the TypeScript compiler recognizes, ported from its own table. */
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

/** @hime5 vite-plus-adopt.extensions.extension-kind-by-name Kinds of source file a module can resolve to, keyed by themselves, so the resolver names a kind rather than spelling it. */
export const EXTENSION_KIND = {
  TypeScript: "TypeScript",
  JavaScript: "JavaScript",
  Declaration: "Declaration",
  Json: "Json",
} as const;

/** @hime5 vite-plus-adopt.extensions.kind-order Every family of files a module resolution may accept, in the canonical order used to normalize and print sets of them. */
const EXTENSION_KIND_ORDER = [
  EXTENSION_KIND.TypeScript,
  EXTENSION_KIND.JavaScript,
  EXTENSION_KIND.Declaration,
  EXTENSION_KIND.Json,
] as const;

export type ExtensionKind = (typeof EXTENSION_KIND_ORDER)[number];

export type Extensions = readonly ExtensionKind[];

/** @hime5 vite-plus-adopt.extensions.kind-names Human-readable label of each file family for messages. */
const EXTENSION_KIND_NAMES: Readonly<Record<ExtensionKind, string>> = {
  TypeScript: "TypeScript",
  JavaScript: "JavaScript",
  Declaration: "Declaration",
  Json: "JSON",
};

export const extensionsOf = (...kinds: readonly ExtensionKind[]): Extensions =>
  pipe(
    EXTENSION_KIND_ORDER,
    Arr.filter((kind) => kinds.includes(kind)),
  );

/** @hime5 vite-plus-adopt.extensions.priority-kinds Families tried first when resolving, TypeScript sources and declarations. */
export const PRIORITY_KINDS: Extensions = extensionsOf("TypeScript", "Declaration");

export const intersectExtensions: Dual2<Extensions, Extensions, Extensions> = Arr.intersection;

export const subtractExtensions: Dual2<Extensions, Extensions, Extensions> = Arr.difference;

export const formatExtensions = (extensions: Extensions): string =>
  pipe(
    extensions,
    Arr.map((kind) => EXTENSION_KIND_NAMES[kind]),
    Arr.join(", "),
  );

/** @hime5 vite-plus-adopt.extensions.supported-ts Suffixes of every TypeScript source and declaration file. */
const SUPPORTED_TS: readonly string[] = [
  Extension.Ts,
  Extension.Tsx,
  Extension.Dts,
  Extension.Cts,
  Extension.Dcts,
  Extension.Mts,
  Extension.Dmts,
];

/** @hime5 vite-plus-adopt.extensions.supported-js Suffixes of every JavaScript source file. */
const SUPPORTED_JS: readonly string[] = [Extension.Js, Extension.Jsx, Extension.Mjs, Extension.Cjs];

/** @hime5 vite-plus-adopt.extensions.supported-declaration Suffixes of TypeScript declaration files. */
const SUPPORTED_DECLARATION: readonly string[] = [Extension.Dts, Extension.Dcts, Extension.Dmts];

/** @hime5 vite-plus-adopt.extensions.supported-ts-implementation Suffixes of TypeScript files that carry code rather than only declarations. */
const SUPPORTED_TS_IMPLEMENTATION: readonly string[] = [
  Extension.Ts,
  Extension.Cts,
  Extension.Mts,
  Extension.Tsx,
];

/** @hime5 vite-plus-adopt.extensions.extractable-ts TypeScript suffixes in matching order, longest declaration forms first so .d.ts wins over .ts. */
const EXTRACTABLE_TS: readonly string[] = [
  Extension.Dts,
  Extension.Dcts,
  Extension.Dmts,
  Extension.Cts,
  Extension.Mts,
  Extension.Ts,
  Extension.Tsx,
];

/** @hime5 vite-plus-adopt.extensions.removable Every known suffix in matching order, used to strip or read a file's extension. */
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

/** @hime5 vite-plus-adopt.extensions.zero Start index when slicing the suffix off a path. */
const ZERO = 0;

const fileExtensionIs = (path: string, extension: string): boolean =>
  path.length > extension.length && Str.endsWith(extension)(path);

export const fileExtensionIsOneOf: {
  (extensions: readonly string[]): (path: string) => boolean;
  (path: string, extensions: readonly string[]): boolean;
} = Fn.dual(DATA_FIRST_ARITY, (path: string, extensions: readonly string[]): boolean =>
  pipe(
    extensions,
    Arr.some((extension) => fileExtensionIs(path, extension)),
  ),
);

const findExtension = (path: string, extensions: readonly string[]): Option.Option<string> =>
  Arr.findFirst(extensions, (extension) => fileExtensionIs(path, extension));

export const hasTSFileExtension = (fileName: string): boolean =>
  fileExtensionIsOneOf(fileName, SUPPORTED_TS);

export const hasJSFileExtension = (fileName: string): boolean =>
  fileExtensionIsOneOf(fileName, SUPPORTED_JS);

/** @hime5 vite-plus-adopt.extensions.arbitrary-declaration Marker inside a name such as foo.d.css.ts that makes a declaration for an arbitrary file type. */
const ARBITRARY_DECLARATION = ".d.";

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

export const isDeclarationFileName = (fileName: string): boolean =>
  Option.isSome(getDeclarationFileExtension(fileName));

export const getAnyExtensionFromPath = (path: string): string => {
  const base = getBaseFileName(path);
  return Str.lastIndexOf(".")(base).pipe(
    Option.match({ onNone: () => "", onSome: (index) => Str.slice(index)(base) }),
  );
};

export const removeFileExtension = (path: string): string =>
  findExtension(path, REMOVABLE).pipe(
    Option.match({
      onNone: () => path,
      onSome: (extension) => Str.slice(ZERO, path.length - extension.length)(path),
    }),
  );

export const tryGetExtensionFromPath = (path: string): Option.Option<string> =>
  findExtension(path, REMOVABLE);

export const tryExtractTSExtension = (fileName: string): Option.Option<string> =>
  findExtension(fileName, EXTRACTABLE_TS);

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

/** @hime5 vite-plus-adopt.extensions.for-kind Suffixes that belong to each file family. */
const EXTENSIONS_FOR_KIND: Readonly<Record<ExtensionKind, readonly string[]>> = {
  TypeScript: [Extension.Ts, Extension.Tsx, Extension.Mts, Extension.Cts],
  JavaScript: [Extension.Js, Extension.Jsx, Extension.Mjs, Extension.Cjs],
  Declaration: [Extension.Dts, Extension.Dmts, Extension.Dcts],
  Json: [Extension.Json],
};

export const extensionIsOk: {
  (extension: string): (extensions: Extensions) => boolean;
  (extensions: Extensions, extension: string): boolean;
} = Fn.dual(DATA_FIRST_ARITY, (extensions: Extensions, extension: string): boolean =>
  pipe(
    EXTENSION_KIND_ORDER,
    Arr.some((kind) => extensions.includes(kind) && EXTENSIONS_FOR_KIND[kind].includes(extension)),
  ),
);
