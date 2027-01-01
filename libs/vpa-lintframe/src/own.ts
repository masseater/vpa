import { checksFailed } from "@r_masseater/vpa";
import type { installAll } from "@r_masseater/vpa";
import {
  Array as Arr,
  Effect,
  Option,
  Predicate,
  Record as Rec,
  Schema,
  SchemaIssue,
  SchemaParser,
  pipe,
} from "effect";

import type { Layer } from "./layers.ts";
import { STRICTLY, lineOf, misfitsOf } from "./misfit.ts";
import { isPlainObject } from "./plain-object.ts";

type ToolError = Effect.Error<typeof installAll>;

type Held<Value> = Exclude<Value, undefined>;

type Join<Value> = (lower: Held<Value>, upper: Held<Value>) => Held<Value>;

/** @stability experimental */
export type Merge<Own> = { readonly [Field in keyof Own]?: Join<Own[Field]> };

/** @internal */
export interface OwnFields<Own> {
  readonly settings: Schema.Codec<Own, unknown>;
  readonly merge?: Merge<Own>;
}

/** @hime5 vpa-lintframe.own.shared-fields */
const SHARED_FIELDS = ["extends", "plugins", "rules", "overrides", "ignores"];

const layered = (lower: unknown, upper: unknown): unknown => {
  if (Predicate.isUndefined(upper)) {
    return lower;
  }
  if (isPlainObject(lower) && isPlainObject(upper)) {
    return Rec.union(lower, upper, layered);
  }
  return upper;
};

const ownFieldsOf = (settings: object): readonly (readonly [string, unknown])[] =>
  pipe(
    Rec.toEntries<string, unknown>({ ...settings }),
    Arr.filter(([field]) => !Arr.contains(SHARED_FIELDS, field)),
  );

const heldIn = <Rule, Own, Field extends keyof Own>(
  layers: readonly Layer<Rule, Own>[],
  field: Field,
): readonly Held<Own[Field]>[] =>
  pipe(
    layers,
    Arr.map(({ settings }): Own[Field] => settings[field]),
    Arr.map((value) => Option.fromUndefinedOr(value)),
    Arr.getSomes,
  );

const joinedIn = <Rule, Own>(
  layers: readonly Layer<Rule, Own>[],
  merge: Merge<Own>,
): Readonly<Record<string, unknown>> => {
  const isJoined = (field: string): field is Extract<keyof Own, string> =>
    Predicate.hasProperty(merge, field);
  const joinedAt = (field: keyof Own): Option.Option<unknown> =>
    pipe(
      Option.fromUndefinedOr(merge[field]),
      Option.flatMap((join) =>
        Arr.match(heldIn(layers, field), {
          onEmpty: () => Option.none(),
          onNonEmpty: ([lowest, ...above]) => Option.some(Arr.reduce(above, lowest, join)),
        }),
      ),
    );
  return pipe(
    Rec.keys({ ...merge }),
    Arr.filter(isJoined),
    Arr.map((field) => [field, joinedAt(field)] as const),
    Rec.fromEntries,
    Rec.getSomes,
  );
};

const ownOf = <Rule, Own>(
  layers: readonly Layer<Rule, Own>[],
  merge: Merge<Own>,
): Readonly<Record<string, unknown>> => {
  const written: Record<string, unknown> = {};
  for (const [field, upper] of pipe(
    layers,
    Arr.flatMap(({ settings }) => ownFieldsOf(settings)),
  )) {
    written[field] = layered(written[field], upper);
  }
  return { ...written, ...joinedIn(layers, merge) };
};

const refuseMisfits = <Own>(
  schema: Schema.Codec<Own, unknown>,
  own: unknown,
): Effect.Effect<Own, ToolError> =>
  SchemaParser.decodeUnknownEffect(schema)(own, STRICTLY).pipe(
    Effect.as(own),
    Effect.filterOrFail(
      Schema.is(schema),
      () => new SchemaIssue.InvalidType(schema.ast, own, STRICTLY),
    ),
    Effect.mapError((issue) =>
      checksFailed(
        "extends と重ねた設定が、リンターの受け取る形に合わない",
        pipe(issue, misfitsOf, Arr.map(lineOf)),
      ),
    ),
  );

/** @internal */
export const ownFrom = <Rule, Own>(
  layers: readonly Layer<Rule, Own>[],
  { settings, merge = {} }: OwnFields<Own>,
): Effect.Effect<Own, ToolError> => refuseMisfits(settings, ownOf(layers, merge));
