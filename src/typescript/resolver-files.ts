import { Array as Arr, Option, String as Str, pipe, Function as Fn } from "effect";

import { dual3 } from "#/dual.ts";

import {
  EXTENSION_KIND,
  Extension,
  isDeclarationFileName,
  isTSFileExtensionForPackageField,
  removeFileExtension,
  tryExtractTSExtension,
} from "./extensions.ts";
import type { ExtensionKind } from "./extensions.ts";
import { Messages, traceMessage } from "./messages.ts";
import { getBaseFileName, getDirectoryPath } from "./paths.ts";
import type { CandidateRequest, PathAndExtension, ResolutionState } from "./resolution-types.ts";

/**
 * Argument count at which the dual file loaders take the request first instead of returning a
 * curried function.
 * @hime5 vite-plus-adopt.resolver-files.data-first-arity
 */
const DATA_FIRST_ARITY = 2;

/**
 * One extension to try appending to a candidate path, with its kind and whether the import named a
 * TypeScript extension.
 */
interface ExtensionAttempt {
  readonly kind: ExtensionKind;
  readonly extension: string;
  readonly usingTsExtension: boolean;
}

/** Builds one extension probe, by default as not coming from an explicit TypeScript extension. */
const attempt = (
  kind: ExtensionKind,
  extension: string,
  usingTsExtension = false,
): ExtensionAttempt => ({
  kind,
  extension,
  usingTsExtension,
});

/** An extension kind paired with the extension text it stands for. */
type Listed = readonly [ExtensionKind, string];

/**
 * Builds the probe order for a group of related extensions, marking the TypeScript ones as explicit
 * when the import named one of them.
 */
const family =
  (typed: readonly string[], listed: readonly Listed[], plain: readonly Listed[]) =>
  (original: string): readonly ExtensionAttempt[] => {
    const explicit = typed.includes(original);
    return [
      ...pipe(
        listed,
        Arr.map(([kind, extension]) => attempt(kind, extension, explicit)),
      ),
      ...pipe(
        plain,
        Arr.map(([kind, extension]) => attempt(kind, extension)),
      ),
    ];
  };

/** Probe order for an import ending in an ES module extension: .mts, .d.mts, then .mjs. */
const esmAttempts = family(
  [Extension.Mts, Extension.Dmts],
  [
    ["TypeScript", Extension.Mts],
    ["Declaration", Extension.Dmts],
  ],
  [["JavaScript", Extension.Mjs]],
);

/** Probe order for an import ending in a CommonJS extension: .cts, .d.cts, then .cjs. */
const cjsAttempts = family(
  [Extension.Cts, Extension.Dcts],
  [
    ["TypeScript", Extension.Cts],
    ["Declaration", Extension.Dcts],
  ],
  [["JavaScript", Extension.Cjs]],
);

/** Probe order for a JSON import: a declaration for the JSON file, then the JSON file itself. */
const jsonAttempts = (): readonly ExtensionAttempt[] => [
  attempt(EXTENSION_KIND.Declaration, ".d.json.ts"),
  attempt(EXTENSION_KIND.Json, Extension.Json),
];

/**
 * TypeScript source probe with the .ts extension.
 * @hime5 vite-plus-adopt.resolver-files.ts-file
 */
const TS_FILE: Listed = ["TypeScript", Extension.Ts];

/**
 * TypeScript JSX source probe with the .tsx extension.
 * @hime5 vite-plus-adopt.resolver-files.tsx-file
 */
const TSX_FILE: Listed = ["TypeScript", Extension.Tsx];

/**
 * Declaration file probe with the .d.ts extension.
 * @hime5 vite-plus-adopt.resolver-files.dts-file
 */
const DTS_FILE: Listed = ["Declaration", Extension.Dts];

/**
 * JavaScript source probe with the .js extension.
 * @hime5 vite-plus-adopt.resolver-files.js-file
 */
const JS_FILE: Listed = ["JavaScript", Extension.Js];

/**
 * JavaScript JSX source probe with the .jsx extension.
 * @hime5 vite-plus-adopt.resolver-files.jsx-file
 */
const JSX_FILE: Listed = ["JavaScript", Extension.Jsx];

/**
 * Probe order for an import ending in a JSX extension, preferring .tsx over .ts and .d.ts, then
 * .jsx and .js.
 */
const jsxAttempts = family([Extension.Tsx], [TSX_FILE, TS_FILE, DTS_FILE], [JSX_FILE, JS_FILE]);

/**
 * Probe order for an import with a .ts, .d.ts, .js or no extension, preferring TypeScript sources
 * and declarations over JavaScript.
 */
const defaultAttempts = family(
  [Extension.Ts, Extension.Dts],
  [TS_FILE, TSX_FILE, DTS_FILE],
  [JS_FILE, JSX_FILE],
);

/**
 * Probe for an import with an unknown extension: only a matching declaration such as .d.css.ts,
 * unless the path is already a declaration.
 */
const arbitraryAttempts = (candidate: string, original: string): readonly ExtensionAttempt[] =>
  Option.liftPredicate(`${candidate}${original}`, (path) => !isDeclarationFileName(path)).pipe(
    Option.match({
      onNone: (): readonly ExtensionAttempt[] => [],
      onSome: () => [attempt(EXTENSION_KIND.Declaration, `.d${original}.ts`)],
    }),
  );

/**
 * Maps the extension an import was written with to the order in which replacement extensions are
 * probed, mirroring TypeScript's resolver.
 * @hime5 vite-plus-adopt.resolver-files.attempts-by-extension
 */
const ATTEMPTS_BY_EXTENSION: Readonly<
  Record<string, (original: string) => readonly ExtensionAttempt[]>
> = {
  [Extension.Mjs]: esmAttempts,
  [Extension.Mts]: esmAttempts,
  [Extension.Dmts]: esmAttempts,
  [Extension.Cjs]: cjsAttempts,
  [Extension.Cts]: cjsAttempts,
  [Extension.Dcts]: cjsAttempts,
  [Extension.Json]: jsonAttempts,
  [Extension.Tsx]: jsxAttempts,
  [Extension.Jsx]: jsxAttempts,
  [Extension.Ts]: defaultAttempts,
  [Extension.Dts]: defaultAttempts,
  [Extension.Js]: defaultAttempts,
  "": defaultAttempts,
};

/**
 * Picks the probe order for an extension, falling back to a declaration probe for extensions
 * TypeScript does not know.
 */
const attemptsFor = (candidate: string, original: string): readonly ExtensionAttempt[] =>
  Option.fromNullishOr(ATTEMPTS_BY_EXTENSION[original]).pipe(
    Option.match({
      onNone: () => arbitraryAttempts(candidate, original),
      onSome: (attempts) => attempts(original),
    }),
  );

/**
 * Zero length, meaning an empty folder path or the start of a string.
 * @hime5 vite-plus-adopt.resolver-files.none
 */
const NONE = 0;

/**
 * Checks whether a file exists through the host and traces the outcome, skipping the check when
 * only failures are recorded.
 */
export const tryFile = dual3(
  (
    fileName: string,
    onlyRecordFailures: boolean,
    state: ResolutionState,
  ): Option.Option<string> => {
    if (onlyRecordFailures) {
      return Option.none();
    }
    if (state.host.fileExists(fileName)) {
      traceMessage(state, Messages.fileExistsUseIt, fileName);
      return Option.some(fileName);
    }
    traceMessage(state, Messages.fileDoesNotExist, fileName);
    return Option.none();
  },
);

/**
 * Tells whether the folder of a candidate path is known not to exist, so probing extensions in it
 * can be skipped.
 */
const directoryProbablyMissing = (candidate: string, state: ResolutionState): boolean => {
  const directory = getDirectoryPath(candidate);
  return directory.length > NONE && !state.host.directoryExists(directory);
};

/** A candidate probe that also remembers the extension the import was written with. */
interface ExtensionRequest extends CandidateRequest {
  readonly originalExtension: string;
}

/**
 * Probes one extension on a candidate and, when found, reports whether it counts as resolved
 * through a TypeScript extension.
 */
const tryAttempt = (
  candidate: string,
  { extension, usingTsExtension }: ExtensionAttempt,
  state: ResolutionState,
): Option.Option<PathAndExtension> =>
  tryFile(`${candidate}${extension}`, false, state).pipe(
    Option.map((path) => ({
      path,
      extension,
      resolvedUsingTsExtension: !state.candidateIsFromPackageJsonField && usingTsExtension,
    })),
  );

/**
 * Probes the allowed extensions for a candidate in TypeScript's order and returns the first file
 * that exists.
 */
const tryAddingExtensions = (
  request: ExtensionRequest,
  state: ResolutionState,
): Option.Option<PathAndExtension> => {
  if (request.onlyRecordFailures || directoryProbablyMissing(request.candidate, state)) {
    return Option.none();
  }
  const attempts = pipe(
    attemptsFor(request.candidate, request.originalExtension),
    Arr.filter(({ kind }) => request.extensions.includes(kind)),
  );
  return Arr.findFirst(attempts, (current) => tryAttempt(request.candidate, current, state));
};

/**
 * Strips the extension an import was written with and probes the extensions that may stand in for
 * it, such as .ts for .js.
 */
const resolveBySwappingExtensionWithTrace = (
  request: CandidateRequest,
  state: ResolutionState,
): Option.Option<PathAndExtension> => {
  const { candidate } = request;
  if (!Str.includes(".")(getBaseFileName(candidate))) {
    return Option.none();
  }
  const removed = removeFileExtension(candidate);
  const extensionless = Option.liftPredicate(removed, (path) => path !== candidate).pipe(
    Option.getOrElse(() =>
      Option.match(Str.lastIndexOf(".")(candidate), {
        onNone: () => candidate,
        onSome: (dot) => Str.slice(NONE, dot)(candidate),
      }),
    ),
  );
  const extension = Str.slice(extensionless.length)(candidate);
  traceMessage(state, Messages.fileHasExtensionStripping, candidate, extension);
  return tryAddingExtensions(
    { ...request, candidate: extensionless, originalExtension: extension },
    state,
  );
};

/**
 * Resolves a candidate path to a file, first by swapping its extension and then, outside ESM mode,
 * by appending extensions.
 */
export const loadModuleFromFile: {
  (state: ResolutionState): (request: CandidateRequest) => Option.Option<PathAndExtension>;
  (request: CandidateRequest, state: ResolutionState): Option.Option<PathAndExtension>;
} = Fn.dual(
  DATA_FIRST_ARITY,
  (request: CandidateRequest, state: ResolutionState): Option.Option<PathAndExtension> =>
    resolveBySwappingExtensionWithTrace(request, state).pipe(
      Option.orElse(() =>
        Option.liftPredicate(state, ({ features }) => !features.esmMode).pipe(
          Option.flatMap(() => tryAddingExtensions({ ...request, originalExtension: "" }, state)),
        ),
      ),
    ),
);

/**
 * Resolves a path taken from a package.json field, using it directly when it already names a
 * TypeScript file and otherwise swapping its extension.
 */
export const loadFileNameFromPackageJsonField: {
  (state: ResolutionState): (request: CandidateRequest) => Option.Option<PathAndExtension>;
  (request: CandidateRequest, state: ResolutionState): Option.Option<PathAndExtension>;
} = Fn.dual(
  DATA_FIRST_ARITY,
  (request: CandidateRequest, state: ResolutionState): Option.Option<PathAndExtension> => {
    const { candidate } = request;
    if (!isTSFileExtensionForPackageField(request.extensions, candidate)) {
      return resolveBySwappingExtensionWithTrace(request, state);
    }
    return tryFile(candidate, request.onlyRecordFailures, state).pipe(
      Option.map(() => ({
        path: candidate,
        extension: Option.getOrElse(tryExtractTSExtension(candidate), () => ""),
        resolvedUsingTsExtension: false,
      })),
    );
  },
);
