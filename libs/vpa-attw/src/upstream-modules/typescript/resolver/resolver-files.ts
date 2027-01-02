import { DECLARATION_EXTENSION, JSON_EXTENSION, SCRIPT_EXTENSION } from "@r_masseater/glossary";
import { Array as Arr, Option, String as Str, pipe } from "effect";

import { dual2, dual3 } from "#/upstream-modules/typescript/dual.ts";
import { getBaseFileName, getDirectoryPath } from "#/upstream-modules/typescript/paths/index.ts";
import {
  EXTENSION_KIND,
  Messages,
  isDeclarationFileName,
  isTSFileExtensionForPackageField,
  removeFileExtension,
  traceMessage,
  tryExtractTSExtension,
} from "#/upstream-modules/typescript/resolution/index.ts";
import type {
  CandidateRequest,
  ExtensionKind,
  PathAndExtension,
  ResolutionState,
} from "#/upstream-modules/typescript/resolution/index.ts";

/** @hime5 vpa-attw.resolver-files.extension-attempt */
interface ExtensionAttempt {
  readonly kind: ExtensionKind;
  readonly extension: string;
  readonly usingTsExtension: boolean;
}

const attempt = (
  kind: ExtensionKind,
  extension: string,
  usingTsExtension = false,
): ExtensionAttempt => ({
  kind,
  extension,
  usingTsExtension,
});

/** @hime5 vpa-attw.resolver-files.listed */
type Listed = readonly [ExtensionKind, string];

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

const esmAttempts = family(
  [SCRIPT_EXTENSION.mts, DECLARATION_EXTENSION.mts],
  [
    [EXTENSION_KIND.TypeScript, SCRIPT_EXTENSION.mts],
    [EXTENSION_KIND.Declaration, DECLARATION_EXTENSION.mts],
  ],
  [[EXTENSION_KIND.JavaScript, SCRIPT_EXTENSION.mjs]],
);

const cjsAttempts = family(
  [SCRIPT_EXTENSION.cts, DECLARATION_EXTENSION.cts],
  [
    [EXTENSION_KIND.TypeScript, SCRIPT_EXTENSION.cts],
    [EXTENSION_KIND.Declaration, DECLARATION_EXTENSION.cts],
  ],
  [[EXTENSION_KIND.JavaScript, SCRIPT_EXTENSION.cjs]],
);

const jsonAttempts = (): readonly ExtensionAttempt[] => [
  attempt(EXTENSION_KIND.Declaration, ".d.json.ts"),
  attempt(EXTENSION_KIND.Json, JSON_EXTENSION),
];

/** @hime5 vpa-attw.resolver-files.ts-file */
const TS_FILE: Listed = [EXTENSION_KIND.TypeScript, SCRIPT_EXTENSION.ts];

/** @hime5 vpa-attw.resolver-files.tsx-file */
const TSX_FILE: Listed = [EXTENSION_KIND.TypeScript, SCRIPT_EXTENSION.tsx];

/** @hime5 vpa-attw.resolver-files.dts-file */
const DTS_FILE: Listed = [EXTENSION_KIND.Declaration, DECLARATION_EXTENSION.ts];

/** @hime5 vpa-attw.resolver-files.js-file */
const JS_FILE: Listed = [EXTENSION_KIND.JavaScript, SCRIPT_EXTENSION.js];

/** @hime5 vpa-attw.resolver-files.jsx-file */
const JSX_FILE: Listed = [EXTENSION_KIND.JavaScript, SCRIPT_EXTENSION.jsx];

const jsxAttempts = family(
  [SCRIPT_EXTENSION.tsx],
  [TSX_FILE, TS_FILE, DTS_FILE],
  [JSX_FILE, JS_FILE],
);

const defaultAttempts = family(
  [SCRIPT_EXTENSION.ts, DECLARATION_EXTENSION.ts],
  [TS_FILE, TSX_FILE, DTS_FILE],
  [JS_FILE, JSX_FILE],
);

const arbitraryAttempts = (candidate: string, original: string): readonly ExtensionAttempt[] =>
  Option.liftPredicate(`${candidate}${original}`, (path) => !isDeclarationFileName(path)).pipe(
    Option.match({
      onNone: (): readonly ExtensionAttempt[] => [],
      onSome: () => [attempt(EXTENSION_KIND.Declaration, `.d${original}.ts`)],
    }),
  );

/** @hime5 vpa-attw.resolver-files.attempts-by-extension */
const ATTEMPTS_BY_EXTENSION: Readonly<
  Record<string, (original: string) => readonly ExtensionAttempt[]>
> = {
  [SCRIPT_EXTENSION.mjs]: esmAttempts,
  [SCRIPT_EXTENSION.mts]: esmAttempts,
  [DECLARATION_EXTENSION.mts]: esmAttempts,
  [SCRIPT_EXTENSION.cjs]: cjsAttempts,
  [SCRIPT_EXTENSION.cts]: cjsAttempts,
  [DECLARATION_EXTENSION.cts]: cjsAttempts,
  [JSON_EXTENSION]: jsonAttempts,
  [SCRIPT_EXTENSION.tsx]: jsxAttempts,
  [SCRIPT_EXTENSION.jsx]: jsxAttempts,
  [SCRIPT_EXTENSION.ts]: defaultAttempts,
  [DECLARATION_EXTENSION.ts]: defaultAttempts,
  [SCRIPT_EXTENSION.js]: defaultAttempts,
  "": defaultAttempts,
};

const attemptsFor = (candidate: string, original: string): readonly ExtensionAttempt[] =>
  Option.fromNullishOr(ATTEMPTS_BY_EXTENSION[original]).pipe(
    Option.match({
      onNone: () => arbitraryAttempts(candidate, original),
      onSome: (attempts) => attempts(original),
    }),
  );

/** @hime5 vpa-attw.resolver-files.no-characters */
const NO_CHARACTERS = 0;

/** @hime5 vpa-attw.resolver-files.path-start */
const PATH_START = 0;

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

const directoryProbablyMissing = (candidate: string, state: ResolutionState): boolean => {
  const directory = getDirectoryPath(candidate);
  return directory.length > NO_CHARACTERS && !state.host.directoryExists(directory);
};

/** @hime5 vpa-attw.resolver-files.extension-request */
interface ExtensionRequest extends CandidateRequest {
  readonly originalExtension: string;
}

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
        onSome: (dot) => Str.slice(PATH_START, dot)(candidate),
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

export const loadModuleFromFile = dual2(
  (request: CandidateRequest, state: ResolutionState): Option.Option<PathAndExtension> =>
    resolveBySwappingExtensionWithTrace(request, state).pipe(
      Option.orElse(() =>
        Option.liftPredicate(state, ({ features }) => !features.esmMode).pipe(
          Option.flatMap(() => tryAddingExtensions({ ...request, originalExtension: "" }, state)),
        ),
      ),
    ),
);

export const loadFileNameFromPackageJsonField = dual2(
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
