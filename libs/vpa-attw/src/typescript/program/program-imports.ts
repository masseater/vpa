import { JSON_EXTENSION, SCRIPT_EXTENSION } from "@r_masseater/glossary";
import { Option, Array as Arr, String as Str, pipe } from "effect";
import type { Node, SourceFile } from "tsrs/ast";
import { isStringLiteralLikeNode } from "tsrs/ast/is";

import { dual3 } from "#/typescript/dual.ts";
import { JS_EXTENSIONS, TS_EXTENSIONS } from "#/typescript/resolution/index.ts";
import type { ResolvedModule } from "#/typescript/resolution/index.ts";
import {
  collectExternalModuleReferences,
  importsOf,
  isJSDocNode,
  isSourceFileJS,
  moduleAugmentationsOf,
} from "#/typescript/source-file.ts";

import { getModeForUsageLocation } from "./module-mode.ts";
import type { IncludeSourceFile, ProgramBuild, ResolvedModuleEntry } from "./program-build.ts";

/** @hime5 vpa-attw.program-imports.module-name-site */
interface ModuleNameSite {
  readonly node: Node;
  readonly text: string;
  readonly isImport: boolean;
}

/** @hime5 vpa-attw.program-imports.import-site */
interface ImportSite {
  readonly site: ModuleNameSite;
  readonly entry: ResolvedModuleEntry;
}

/** @hime5 vpa-attw.program-imports.import-walk */
interface ImportWalk {
  readonly build: ProgramBuild;
  readonly include: IncludeSourceFile;
  readonly importer: SourceFile;
}

/** @hime5 vpa-attw.program-imports.max-node-module-js-depth */
const MAX_NODE_MODULE_JS_DEPTH = 0;

/** @hime5 vpa-attw.program-imports.empty */
const EMPTY = 0;

/** @hime5 vpa-attw.program-imports.ts-resolutions */
const TS_RESOLUTIONS: ReadonlySet<string> = new Set(TS_EXTENSIONS);

/** @hime5 vpa-attw.program-imports.js-resolutions */
const JS_RESOLUTIONS: ReadonlySet<string> = new Set(JS_EXTENSIONS);

/** @hime5 vpa-attw.program-imports.jsx-extensions */
const JSX_EXTENSIONS: ReadonlySet<string> = new Set([SCRIPT_EXTENSION.tsx, SCRIPT_EXTENSION.jsx]);

const isTsOrJsonResolution = (extension: string): boolean =>
  TS_RESOLUTIONS.has(extension) ||
  extension === JSON_EXTENSION ||
  (Str.startsWith(".d.")(extension) && Str.endsWith(SCRIPT_EXTENSION.ts)(extension));

const isKnownExtension = (extension: string): boolean =>
  TS_RESOLUTIONS.has(extension) || JS_RESOLUTIONS.has(extension) || extension === JSON_EXTENSION;

const hasResolutionDiagnostic = (module: ResolvedModule, importer: SourceFile): boolean =>
  JSX_EXTENSIONS.has(module.extension) ||
  (!isKnownExtension(module.extension) && !importer.isDeclarationFile);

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

const moduleNameSitesOf = (sourceFile: SourceFile): readonly ModuleNameSite[] =>
  pipe(
    [
      ...literalSites(importsOf(sourceFile), true),
      ...literalSites(moduleAugmentationsOf(sourceFile), false),
    ],
    Arr.filter(({ text }) => !Arr.contains(sourceFile.ambientModuleNames, text)),
  );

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

const isAllowedExtension = (walk: ImportWalk, module: ResolvedModule): boolean =>
  isTsOrJsonResolution(module.extension) || walk.build.options.allowJs;

const isVisibleSite = (walk: ImportWalk, site: ModuleNameSite): boolean =>
  site.isImport && (isSourceFileJS(walk.importer) || !isJSDocNode(site.node));

const shouldAddFile = (walk: ImportWalk, site: ModuleNameSite, module: ResolvedModule): boolean =>
  !hasResolutionDiagnostic(module, walk.importer) &&
  isAllowedExtension(walk, module) &&
  isVisibleSite(walk, site);

const isElidedImport = (build: ProgramBuild, module: ResolvedModule): boolean =>
  module.isExternalLibraryImport &&
  !isTsOrJsonResolution(module.extension) &&
  build.depth.current() > MAX_NODE_MODULE_JS_DEPTH;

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
