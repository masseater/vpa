import { Option, Array as Arr, String as Str, pipe } from "effect";
import type { Node, SourceFile } from "tsrs/ast";
import { isStringLiteralLikeNode } from "tsrs/ast/is";

import { dual3 } from "#/dual.ts";

import { getModeForUsageLocation } from "./module-mode.ts";
import type { IncludeSourceFile, ProgramBuild, ResolvedModuleEntry } from "./program-build.ts";
import type { ResolvedModule } from "./resolution-types.ts";
import {
  collectExternalModuleReferences,
  importsOf,
  isJSDocNode,
  isSourceFileJS,
  moduleAugmentationsOf,
} from "./source-file.ts";

/**
 * A string literal in a source file that names a module, either from an import or from a module
 * augmentation, kept with its syntax node.
 */
interface ModuleNameSite {
  readonly node: Node;
  readonly text: string;
  readonly isImport: boolean;
}

/**
 * A module specifier paired with the resolution the program host gave it, so the program can both
 * record and follow it.
 */
interface ImportSite {
  readonly site: ModuleNameSite;
  readonly entry: ResolvedModuleEntry;
}

/**
 * Everything needed while following the resolved imports of one importing file: the program being
 * built, the callback that adds a file and the importer itself.
 */
interface ImportWalk {
  readonly build: ProgramBuild;
  readonly include: IncludeSourceFile;
  readonly importer: SourceFile;
}

/**
 * How deep into node_modules a JavaScript resolution is still followed; at zero, JavaScript reached
 * from a package is elided rather than added to the program.
 * @hime5 vite-plus-adopt.program-imports.max-node-module-js-depth
 */
const MAX_NODE_MODULE_JS_DEPTH = 0;

/**
 * Count of module specifiers meaning a file imports nothing, so resolution is skipped.
 * @hime5 vite-plus-adopt.program-imports.empty
 */
const EMPTY = 0;

/**
 * File extensions of TypeScript sources and declaration files, whose resolutions are always added
 * to the program.
 * @hime5 vite-plus-adopt.program-imports.ts-extensions
 */
const TS_EXTENSIONS: ReadonlySet<string> = new Set([
  ".ts",
  ".tsx",
  ".d.ts",
  ".cts",
  ".d.cts",
  ".mts",
  ".d.mts",
]);

/**
 * File extensions of JavaScript sources, which join the program only when allowJs is on.
 * @hime5 vite-plus-adopt.program-imports.js-extensions
 */
const JS_EXTENSIONS: ReadonlySet<string> = new Set([".js", ".jsx", ".mjs", ".cjs"]);

/**
 * File extensions of JSX sources, whose resolution yields a diagnostic instead of a program file.
 * @hime5 vite-plus-adopt.program-imports.jsx-extensions
 */
const JSX_EXTENSIONS: ReadonlySet<string> = new Set([".tsx", ".jsx"]);

/**
 * Tells whether a resolved file is TypeScript, an arbitrary-extension declaration file or JSON, the
 * kinds a program includes without allowJs.
 */
const isTsOrJsonResolution = (extension: string): boolean =>
  TS_EXTENSIONS.has(extension) ||
  extension === ".json" ||
  (Str.startsWith(".d.")(extension) && Str.endsWith(".ts")(extension));

/**
 * Tells whether a resolved file has an extension the compiler can load at all: TypeScript,
 * JavaScript or JSON.
 */
const isKnownExtension = (extension: string): boolean =>
  TS_EXTENSIONS.has(extension) || JS_EXTENSIONS.has(extension) || extension === ".json";

/**
 * Tells whether resolving to a module would be reported instead of included, as for JSX targets or
 * unknown extensions imported from a non-declaration file.
 */
const hasResolutionDiagnostic = (module: ResolvedModule, importer: SourceFile): boolean =>
  JSX_EXTENSIONS.has(module.extension) ||
  (!isKnownExtension(module.extension) && !importer.isDeclarationFile);

/**
 * Keeps the string literal nodes among module references, recording whether they came from imports.
 */
const literalSites = (nodes: readonly Node[], isImport: boolean): readonly ModuleNameSite[] =>
  pipe(
    nodes,
    Arr.flatMap((node) => {
      if (isStringLiteralLikeNode(node)) {
        return [{ node, text: node.text, isImport }];
      }
      return [];
    }),
  );

/**
 * Collects every module specifier of a source file, its imports first and then its module
 * augmentations.
 */
const moduleNameSitesOf = (sourceFile: SourceFile): readonly ModuleNameSite[] => [
  ...literalSites(importsOf(sourceFile), true),
  ...literalSites(moduleAugmentationsOf(sourceFile), false),
];

/**
 * Resolves one module specifier through the program host with the mode its usage location implies.
 */
const resolveSite = (
  build: ProgramBuild,
  importer: SourceFile,
  site: ModuleNameSite,
): ImportSite => {
  const mode = getModeForUsageLocation(importer, site.node, build.host.modeOptions);
  const resolution = build.host.resolveModuleName({
    moduleName: site.text,
    containingFile: importer.fileName,
    mode,
    noDtsResolution: build.options.noDtsResolution,
  });
  return { site, entry: { moduleName: site.text, mode, resolution } };
};

/** Tells whether the program may add a resolved file given its extension and the allowJs option. */
const isAllowedExtension = (walk: ImportWalk, module: ResolvedModule): boolean =>
  isTsOrJsonResolution(module.extension) || walk.build.options.allowJs;

/**
 * Tells whether a specifier should pull its file into the program: it must be an import, and inside
 * a TypeScript file not one written in JSDoc.
 */
const isVisibleSite = (walk: ImportWalk, site: ModuleNameSite): boolean =>
  site.isImport && (isSourceFileJS(walk.importer) || !isJSDocNode(site.node));

/**
 * Decides whether a resolved import becomes a program file: no resolution diagnostic, an allowed
 * extension and a visible import.
 */
const shouldAddFile = (walk: ImportWalk, site: ModuleNameSite, module: ResolvedModule): boolean =>
  !hasResolutionDiagnostic(module, walk.importer) &&
  isAllowedExtension(walk, module) &&
  isVisibleSite(walk, site);

/**
 * Tells whether a JavaScript file reached through node_modules is too deep to follow and so is
 * marked elided instead of added.
 */
const isElidedImport = (build: ProgramBuild, module: ResolvedModule): boolean =>
  module.isExternalLibraryImport &&
  !isTsOrJsonResolution(module.extension) &&
  build.depth.current() > MAX_NODE_MODULE_JS_DEPTH;

/**
 * Handles one resolved import while tracking node_modules depth, either marking the importer as
 * eliding it or adding the resolved file to the program.
 */
const followResolvedModule = (
  walk: ImportWalk,
  site: ModuleNameSite,
  module: ResolvedModule,
): void => {
  const { build } = walk;
  build.depth.enter(module.isExternalLibraryImport);
  if (isElidedImport(build, module)) {
    build.registry.setFlag(walk.importer.fileName, "elided", true);
  } else if (shouldAddFile(walk, site, module)) {
    walk.include(build, {
      fileName: module.resolvedFileName,
      isDefaultLib: false,
      packageId: module.packageId,
    });
  }
  build.depth.leave(module.isExternalLibraryImport);
};

/**
 * Resolves all module specifiers of an imported source file, records the resolutions and adds the
 * files they point to into the program being built.
 */
export const processImportedModules = dual3(
  (build: ProgramBuild, importer: SourceFile, include: IncludeSourceFile): void => {
    collectExternalModuleReferences(importer);
    const sites = moduleNameSitesOf(importer);
    if (sites.length === EMPTY) {
      return;
    }
    const resolved = pipe(
      sites,
      Arr.map((site) => resolveSite(build, importer, site)),
    );
    build.registry.recordResolutions(
      importer.fileName,
      pipe(
        resolved,
        Arr.map(({ entry }) => entry),
      ),
    );
    const walk: ImportWalk = { build, include, importer };
    for (const { site, entry } of resolved) {
      for (const module of Option.toArray(entry.resolution.resolvedModule)) {
        followResolvedModule(walk, site, module);
      }
    }
  },
);
