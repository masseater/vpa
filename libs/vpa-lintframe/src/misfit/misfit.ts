import {
  Array as Arr,
  Formatter,
  Match,
  Predicate,
  Record as Rec,
  SchemaAST,
  SchemaIssue,
  pipe,
} from "effect";

/**
 * @hime5 vpa-lintframe.misfit.place
 * @internal
 */
export type Place = readonly PropertyKey[];

/**
 * @hime5 vpa-lintframe.misfit.misfit
 * @internal
 */
export interface Misfit {
  readonly at: Place;
  readonly told: string;
}

/**
 * @hime5 vpa-lintframe.misfit.missing
 * @internal
 */
export const MISSING = "書かないといけない";

/**
 * @hime5 vpa-lintframe.misfit.strictly
 * @internal
 */
export const STRICTLY = {
  errors: "all",
  onExcessProperty: "error",
  reportInput: true,
} satisfies SchemaAST.ParseOptions;

/** @internal */
export const unknownName = (takes: readonly string[]): string =>
  Arr.match(takes, {
    onEmpty: () => "この名前は無い。受け取るオプションは 1 つも無い",
    onNonEmpty: (names) => `この名前は無い。使えるのは ${Arr.join(names, ", ")}`,
  });

/** @internal */
export const everyName = (options: Readonly<Record<string, unknown>>): readonly Misfit[] =>
  pipe(
    Rec.keys(options),
    Arr.map((name) => ({ at: [name], told: unknownName([]) })),
  );

const toldOf: SchemaIssue.LeafHook = (issue) =>
  Match.value(issue).pipe(
    Match.tag("MissingKey", () => MISSING),
    Match.tag("UnexpectedKey", (unexpected) => {
      if (SchemaAST.isObjects(unexpected.ast)) {
        return pipe(
          unexpected.ast.propertySignatures,
          Arr.map(({ name }) => String(name)),
          unknownName,
        );
      }
      return SchemaIssue.defaultLeafHook(unexpected);
    }),
    Match.orElse(SchemaIssue.defaultLeafHook),
  );

/** @hime5 vpa-lintframe.misfit.formatted */
const formatted = SchemaIssue.makeFormatterStandardSchemaV1({ leafHook: toldOf });

const stepOf = (step: PropertyKey | { readonly key: PropertyKey }): PropertyKey => {
  if (Predicate.isObject(step)) {
    return step.key;
  }
  return step;
};

/** @internal */
export const misfitsOf = (issue: SchemaIssue.Issue): readonly Misfit[] =>
  pipe(
    formatted(issue).issues,
    Arr.map(({ message, path = [] }) => ({ at: pipe(path, Arr.map(stepOf)), told: message })),
  );

/** @internal */
export const placed =
  (at: Place) =>
  (misfit: Misfit): Misfit => ({ ...misfit, at: [...at, ...misfit.at] });

/** @internal */
export const placeText = (at: Place): string =>
  pipe(
    at,
    Arr.map((step) => `[${Formatter.format(step)}]`),
    Arr.join(""),
  );

/** @internal */
export const lineOf = ({ at, told }: Misfit): string => `${placeText(at)}: ${told}`;
