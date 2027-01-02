import { Option, Predicate, Record as Rec } from "effect";

import { dual3 } from "#/upstream-modules/typescript/dual.ts";
import { combinePaths, normalizePath } from "#/upstream-modules/typescript/paths/index.ts";
import { Messages, traceMessage } from "#/upstream-modules/typescript/resolution/index.ts";
import type {
  PackageJsonContent,
  ResolutionState,
} from "#/upstream-modules/typescript/resolution/index.ts";

/** @hime5 vpa-attw.package-json-fields.field-request */
export interface FieldRequest {
  readonly field: string;
  readonly expected: "string" | "object";
}

/** @hime5 vpa-attw.package-json-fields.path-field-request */
interface PathFieldRequest {
  readonly field: string;
  readonly baseDirectory: string;
}

/** @hime5 vpa-attw.package-json-fields.no-characters */
const NO_CHARACTERS = 0;

const typeName = (value: unknown): string => {
  if (Predicate.isNull(value)) {
    return "null";
  }
  return typeof value;
};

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

const resolvePathWithTrace = (
  fileName: string,
  { field, baseDirectory }: PathFieldRequest,
  state: ResolutionState,
): Option.Option<string> => {
  if (fileName.length === NO_CHARACTERS) {
    traceMessage(state, Messages.packageJsonFalsyField, field);
    return Option.none();
  }
  const path = normalizePath(combinePaths(baseDirectory, fileName));
  traceMessage(state, Messages.packageJsonFieldReferences, field, fileName, path);
  return Option.some(path);
};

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

export const readPackageJsonMainField = dual3(
  (
    content: PackageJsonContent,
    baseDirectory: string,
    state: ResolutionState,
  ): Option.Option<string> =>
    resolvePackageJsonPathWithTrace(content, { field: "main", baseDirectory }, state),
);

export const asRecord = (value: unknown): Readonly<Record<string, unknown>> =>
  Option.liftPredicate(value, Predicate.isObject).pipe(Option.getOrElse(() => ({})));
