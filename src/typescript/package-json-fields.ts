import { Option, Predicate, Record as Rec } from "effect";

import { dual3 } from "#/dual.ts";

import { Messages, traceMessage } from "./messages.ts";
import { combinePaths, normalizePath } from "./paths.ts";
import type { PackageJsonContent, ResolutionState } from "./resolution-types.ts";

/** A package.json field to read together with the JSON kind its value must have. */
export interface FieldRequest {
  readonly field: string;
  readonly expected: "string" | "object";
}

/** A package.json field that names a file, with the package folder the file path is relative to. */
interface PathFieldRequest {
  readonly field: string;
  readonly baseDirectory: string;
}

/**
 * Length of a blank file name, which a path field treats as unset and reports in the trace.
 * @hime5 vite-plus-adopt.package-json-fields.empty-length
 */
const EMPTY = 0;

/** Names the JSON kind of a value for the trace message, telling null apart from objects. */
const typeName = (value: unknown): string => {
  if (Predicate.isNull(value)) {
    return "null";
  }
  return typeof value;
};

/**
 * Reads one field of a package.json when it exists with the expected kind, tracing why it was
 * skipped otherwise, as TypeScript's resolver does.
 */
export const resolvePackageJsonFieldWithTrace = dual3(
  (
    content: PackageJsonContent,
    { field, expected }: FieldRequest,
    state: ResolutionState,
  ): Option.Option<unknown> => {
    if (!Rec.has(content, field)) {
      traceMessage(state, Messages.packageJsonMissingField, field);
      return Option.none();
    }
    const value = content[field];
    if (typeof value !== expected || Predicate.isNull(value)) {
      traceMessage(state, Messages.expectedFieldType, field, expected, typeName(value));
      return Option.none();
    }
    return Option.some(value);
  },
);

/**
 * Turns a file name taken from package.json into a normalized path under the package folder,
 * tracing the result.
 */
const resolvePathWithTrace = (
  fileName: string,
  { field, baseDirectory }: PathFieldRequest,
  state: ResolutionState,
): Option.Option<string> => {
  if (fileName.length === EMPTY) {
    traceMessage(state, Messages.packageJsonFalsyField, field);
    return Option.none();
  }
  const path = normalizePath(combinePaths(baseDirectory, fileName));
  traceMessage(state, Messages.packageJsonFieldReferences, field, fileName, path);
  return Option.some(path);
};

/**
 * Reads a string field of package.json and resolves the file it references under the package
 * folder.
 */
const resolvePackageJsonPathWithTrace = (
  content: PackageJsonContent,
  request: PathFieldRequest,
  state: ResolutionState,
): Option.Option<string> =>
  resolvePackageJsonFieldWithTrace(
    content,
    { field: request.field, expected: "string" },
    state,
  ).pipe(
    Option.filter((value) => Predicate.isString(value)),
    Option.flatMap((fileName) => resolvePathWithTrace(fileName, request, state)),
  );

/** Finds the declaration file a package points to, trying typings before types like TypeScript. */
export const readPackageJsonTypesFields = dual3(
  (
    content: PackageJsonContent,
    baseDirectory: string,
    state: ResolutionState,
  ): Option.Option<string> =>
    resolvePackageJsonPathWithTrace(content, { field: "typings", baseDirectory }, state).pipe(
      Option.orElse(() =>
        resolvePackageJsonPathWithTrace(content, { field: "types", baseDirectory }, state),
      ),
    ),
);

/**
 * Finds the entry file a package declares under main, for resolution without declaration fields.
 */
export const readPackageJsonMainField = dual3(
  (
    content: PackageJsonContent,
    baseDirectory: string,
    state: ResolutionState,
  ): Option.Option<string> =>
    resolvePackageJsonPathWithTrace(content, { field: "main", baseDirectory }, state),
);

/** Treats an unknown JSON value as an object, falling back to an empty one when it is not. */
export const asRecord = (value: unknown): Readonly<Record<string, unknown>> =>
  Option.liftPredicate(value, Predicate.isObject).pipe(Option.getOrElse(() => ({})));
