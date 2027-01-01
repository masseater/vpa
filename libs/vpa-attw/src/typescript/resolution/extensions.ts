import { DECLARATION_EXTENSION, JSON_EXTENSION, SCRIPT_EXTENSION } from "@r_masseater/glossary";
import { Array as Arr, Option, pipe, String as Str } from "effect";

import { dual2 } from "#/typescript/dual.ts";
import type { Dual2 } from "#/typescript/dual.ts";
import { getBaseFileName } from "#/typescript/paths/index.ts";

/** @hime5 vpa-attw.extensions.extension-kind-by-name */
export const EXTENSION_KIND = {
  TypeScript: "TypeScript",
  JavaScript: "JavaScript",
  Declaration: "Declaration",
  Json: "Json",
} as const;

const EXTENSION_KIND_ORDER = [
  EXTENSION_KIND.TypeScript,
  EXTENSION_KIND.JavaScript,
  EXTENSION_KIND.Declaration,
  EXTENSION_KIND.Json,
] as const;

export type ExtensionKind = (typeof EXTENSION_KIND_ORDER)[number];

/** @hime5 vpa-attw.extensions.extensions */
export type Extensions = readonly ExtensionKind[];

/** @hime5 vpa-attw.extensions.kind-names */
const EXTENSION_KIND_NAMES: Readonly<Record<ExtensionKind, string>> = {
  ...EXTENSION_KIND,
  Json: "JSON",
};

export const extensionsOf = (...kinds: readonly ExtensionKind[]): Extensions =>
  pipe(
    EXTENSION_KIND_ORDER,
    Arr.filter((kind) => kinds.includes(kind)),
  );

/** @hime5 vpa-attw.extensions.priority-kinds */
export const PRIORITY_KINDS: Extensions = extensionsOf(
  EXTENSION_KIND.TypeScript,
  EXTENSION_KIND.Declaration,
);

export const intersectExtensions: Dual2<Extensions, Extensions, Extensions> = Arr.intersection;

export const subtractExtensions: Dual2<Extensions, Extensions, Extensions> = Arr.difference;

export const formatExtensions = (extensions: Extensions): string =>
  pipe(
    extensions,
    Arr.map((kind) => EXTENSION_KIND_NAMES[kind]),
    Arr.join(", "),
  );

/** @hime5 vpa-attw.extensions.ts-extensions */
export const TS_EXTENSIONS: readonly string[] = [
  SCRIPT_EXTENSION.ts,
  SCRIPT_EXTENSION.tsx,
  DECLARATION_EXTENSION.ts,
  SCRIPT_EXTENSION.cts,
  DECLARATION_EXTENSION.cts,
  SCRIPT_EXTENSION.mts,
  DECLARATION_EXTENSION.mts,
];

/** @hime5 vpa-attw.extensions.js-extensions */
export const JS_EXTENSIONS: readonly string[] = [
  SCRIPT_EXTENSION.js,
  SCRIPT_EXTENSION.jsx,
  SCRIPT_EXTENSION.mjs,
  SCRIPT_EXTENSION.cjs,
];

/** @hime5 vpa-attw.extensions.supported-declaration */
const SUPPORTED_DECLARATION: readonly string[] = [
  DECLARATION_EXTENSION.ts,
  DECLARATION_EXTENSION.cts,
  DECLARATION_EXTENSION.mts,
];

/** @hime5 vpa-attw.extensions.supported-ts-implementation */
const SUPPORTED_TS_IMPLEMENTATION: readonly string[] = [
  SCRIPT_EXTENSION.ts,
  SCRIPT_EXTENSION.cts,
  SCRIPT_EXTENSION.mts,
  SCRIPT_EXTENSION.tsx,
];

/** @hime5 vpa-attw.extensions.extractable-ts */
const EXTRACTABLE_TS: readonly string[] = [
  DECLARATION_EXTENSION.ts,
  DECLARATION_EXTENSION.cts,
  DECLARATION_EXTENSION.mts,
  SCRIPT_EXTENSION.cts,
  SCRIPT_EXTENSION.mts,
  SCRIPT_EXTENSION.ts,
  SCRIPT_EXTENSION.tsx,
];

/** @hime5 vpa-attw.extensions.removable */
const REMOVABLE: readonly string[] = [
  DECLARATION_EXTENSION.ts,
  DECLARATION_EXTENSION.mts,
  DECLARATION_EXTENSION.cts,
  SCRIPT_EXTENSION.mjs,
  SCRIPT_EXTENSION.mts,
  SCRIPT_EXTENSION.cjs,
  SCRIPT_EXTENSION.cts,
  SCRIPT_EXTENSION.ts,
  SCRIPT_EXTENSION.js,
  SCRIPT_EXTENSION.tsx,
  SCRIPT_EXTENSION.jsx,
  JSON_EXTENSION,
];

/** @hime5 vpa-attw.extensions.zero */
const ZERO = 0;

const fileExtensionIs = (path: string, extension: string): boolean =>
  path.length > extension.length && Str.endsWith(extension)(path);

export const fileExtensionIsOneOf = dual2((path: string, extensions: readonly string[]): boolean =>
  pipe(
    extensions,
    Arr.some((extension) => fileExtensionIs(path, extension)),
  ),
);

const findExtension = (path: string, extensions: readonly string[]): Option.Option<string> =>
  Arr.findFirst(extensions, (extension) => fileExtensionIs(path, extension));

export const hasTSFileExtension = (fileName: string): boolean =>
  fileExtensionIsOneOf(fileName, TS_EXTENSIONS);

export const hasJSFileExtension = (fileName: string): boolean =>
  fileExtensionIsOneOf(fileName, JS_EXTENSIONS);

/** @hime5 vpa-attw.extensions.arbitrary-declaration */
const ARBITRARY_DECLARATION = ".d.";

const getDeclarationFileExtension = (fileName: string): Option.Option<string> =>
  Arr.findFirst(SUPPORTED_DECLARATION, (extension) => Str.endsWith(extension)(fileName)).pipe(
    Option.orElse(() =>
      Option.liftPredicate(fileName, (name) => fileExtensionIs(name, SCRIPT_EXTENSION.ts)).pipe(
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

export const isTSFileExtensionForPackageField = dual2(
  (extensions: Extensions, candidate: string): boolean =>
    (extensions.includes(EXTENSION_KIND.TypeScript) &&
      fileExtensionIsOneOf(candidate, SUPPORTED_TS_IMPLEMENTATION)) ||
    (extensions.includes(EXTENSION_KIND.Declaration) &&
      fileExtensionIsOneOf(candidate, SUPPORTED_DECLARATION)),
);

/** @hime5 vpa-attw.extensions.for-kind */
const EXTENSIONS_FOR_KIND: Readonly<Record<ExtensionKind, readonly string[]>> = {
  TypeScript: [
    SCRIPT_EXTENSION.ts,
    SCRIPT_EXTENSION.tsx,
    SCRIPT_EXTENSION.mts,
    SCRIPT_EXTENSION.cts,
  ],
  JavaScript: [
    SCRIPT_EXTENSION.js,
    SCRIPT_EXTENSION.jsx,
    SCRIPT_EXTENSION.mjs,
    SCRIPT_EXTENSION.cjs,
  ],
  Declaration: [DECLARATION_EXTENSION.ts, DECLARATION_EXTENSION.mts, DECLARATION_EXTENSION.cts],
  Json: [JSON_EXTENSION],
};

export const extensionIsOk = dual2((extensions: Extensions, extension: string): boolean =>
  pipe(
    EXTENSION_KIND_ORDER,
    Arr.some((kind) => extensions.includes(kind) && EXTENSIONS_FOR_KIND[kind].includes(extension)),
  ),
);
