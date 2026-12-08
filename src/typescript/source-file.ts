import { Option, Function as Fn } from "effect";
import { NodeFlags, ScriptKind } from "tsrs/ast";
import type { Node, SourceFile } from "tsrs/ast";
import { isSourceFile } from "tsrs/ast/is";

import { hasFlag } from "./flags.ts";
import type { PackageJsonInfo, ResolutionMode } from "./resolution-types.ts";

/**
 * Argument count that marks a call of a dual function as data first.
 * @hime5 vite-plus-adopt.source-file.data-first-arity
 */
const DATA_FIRST_ARITY = 2;

/**
 * Per-file module data kept beside a parsed source, mirroring fields the TypeScript compiler stores
 * on its own SourceFile.
 */
interface FileInfo {
  readonly impliedNodeFormat: Option.Option<ResolutionMode>;
  readonly packageJsonScope: Option.Option<PackageJsonInfo>;
  readonly imports: readonly Node[];
  readonly moduleAugmentations: readonly Node[];
}

/**
 * Side table holding module data for each parsed source without changing the parser's objects.
 * @hime5 vite-plus-adopt.source-file.infos
 */
const infos = new WeakMap<SourceFile, FileInfo>();

/**
 * Property descriptor that lets imports and module augmentations be redefined later, as when the
 * compiler collects them lazily.
 * @hime5 vite-plus-adopt.source-file.unset-descriptor
 */
const UNSET = Object.freeze({
  writable: true,
  configurable: true,
  enumerable: true,
});

/**
 * Records a parsed file's implied module format and hides its import lists until references are
 * collected.
 */
export const attachFileInfo: {
  (impliedNodeFormat: Option.Option<ResolutionMode>): (sourceFile: SourceFile) => SourceFile;
  (sourceFile: SourceFile, impliedNodeFormat: Option.Option<ResolutionMode>): SourceFile;
} = Fn.dual(
  DATA_FIRST_ARITY,
  (sourceFile: SourceFile, impliedNodeFormat: Option.Option<ResolutionMode>): SourceFile => {
    infos.set(sourceFile, {
      impliedNodeFormat,
      packageJsonScope: Option.none(),
      imports: sourceFile.imports,
      moduleAugmentations: sourceFile.moduleAugmentations,
    });
    Object.defineProperty(sourceFile, "imports", UNSET);
    Object.defineProperty(sourceFile, "moduleAugmentations", UNSET);
    return sourceFile;
  },
);

/** Looks up the side-table entry for a parsed file, if one was attached. */
const infoOf = (sourceFile: SourceFile): Option.Option<FileInfo> =>
  Option.fromNullishOr(infos.get(sourceFile));

/** ESM or CommonJS format a file gets from its extension and package scope, if known. */
export const impliedNodeFormatOf = (sourceFile: SourceFile): Option.Option<ResolutionMode> =>
  Option.flatMap(infoOf(sourceFile), (info) => info.impliedNodeFormat);

/** Nearest package.json that governs a file, once the program has found it. */
export const packageJsonScopeOf = (sourceFile: SourceFile): Option.Option<PackageJsonInfo> =>
  Option.flatMap(infoOf(sourceFile), (info) => info.packageJsonScope);

/** Stores the governing package.json for a file that already has attached module data. */
export const setPackageJsonScope: {
  (scope: Option.Option<PackageJsonInfo>): (sourceFile: SourceFile) => void;
  (sourceFile: SourceFile, scope: Option.Option<PackageJsonInfo>): void;
} = Fn.dual(
  DATA_FIRST_ARITY,
  (sourceFile: SourceFile, scope: Option.Option<PackageJsonInfo>): void => {
    Option.map(infoOf(sourceFile), (info) =>
      infos.set(sourceFile, { ...info, packageJsonScope: scope }),
    );
  },
);

/**
 * Restores the import and module-augmentation lists on a file, the step the compiler runs before
 * resolving its imports.
 */
export const collectExternalModuleReferences = (sourceFile: SourceFile): void => {
  Option.map(infoOf(sourceFile), (info) => {
    Object.defineProperty(sourceFile, "imports", { ...UNSET, value: info.imports });
    Object.defineProperty(sourceFile, "moduleAugmentations", {
      ...UNSET,
      value: info.moduleAugmentations,
    });
    return info;
  });
};

/** Module specifiers a file imports, read from the side table when present. */
export const importsOf = (sourceFile: SourceFile): readonly Node[] =>
  Option.match(infoOf(sourceFile), {
    onNone: () => sourceFile.imports,
    onSome: (info) => info.imports,
  });

/** Declarations in a file that augment other modules, read from the side table when present. */
export const moduleAugmentationsOf = (sourceFile: SourceFile): readonly Node[] =>
  Option.match(infoOf(sourceFile), {
    onNone: () => sourceFile.moduleAugmentations,
    onSome: (info) => info.moduleAugmentations,
  });

/** Tells whether a file was parsed as JavaScript or JSX rather than TypeScript. */
export const isSourceFileJS = (sourceFile: SourceFile): boolean =>
  sourceFile.scriptKind === ScriptKind.JS || sourceFile.scriptKind === ScriptKind.JSX;

/** Tells whether a syntax node came from a JSDoc comment. */
export const isJSDocNode = (node: Node): boolean => hasFlag(node.flags, NodeFlags.JSDoc);

/** Walks up parent links to the file that contains a node. */
export const sourceFileOf = (node: Node): SourceFile => {
  let current = node;
  while (!isSourceFile(current)) {
    current = current.parent;
  }
  return current;
};
