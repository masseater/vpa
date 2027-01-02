import {
  Array as Arr,
  Option,
  Predicate,
  Record as Rec,
  Result,
  Struct,
  identity,
  pipe,
} from "effect";

import { ANYTHING, belowDirectory, inDirectory } from "#/compose/overlapping-globs/index.ts";
import type { Area } from "#/compose/overlapping-globs/index.ts";

import type { Speaker } from "./speaker.ts";

/** @hime5 vpa-presets.compose.fields */
export type Fields = Readonly<Record<string, unknown>>;

/** @hime5 vpa-presets.compose.section */
export interface Section {
  readonly by: Speaker;
  readonly area: Area;
  readonly value: unknown;
}

/** @hime5 vpa-presets.compose.nothing-written */
const NOTHING_WRITTEN: readonly unknown[] = [[], {}];

export const isRecord = Predicate.compose(
  Predicate.isObject,
  (value): value is Fields => Object.getPrototypeOf(value) === Object.prototype,
);

export const recordOf = (value: unknown): Fields =>
  pipe(
    Option.liftPredicate(value, isRecord),
    Option.getOrElse(() => ({})),
  );

export const isNothing = (value: unknown): boolean => Arr.contains(NOTHING_WRITTEN, value);

export const filled = (fields: Fields): Fields =>
  pipe(fields, Rec.filter(Predicate.not(isNothing)));

export const nested = ([name, ...below]: readonly string[], value: unknown): unknown => {
  if (Predicate.isUndefined(name)) {
    return value;
  }
  return { [name]: nested(below, value) };
};

const merged = (lower: unknown, upper: unknown): unknown => {
  if (isRecord(lower)) {
    return Rec.union(lower, recordOf(upper), merged);
  }
  return [...Arr.ensure(lower), ...Arr.ensure(upper)];
};

export const joined = (parts: readonly unknown[]): unknown => {
  let whole: unknown = {};
  for (const part of parts) {
    whole = merged(whole, part);
  }
  return whole;
};

export const wholeOf = ({ directory }: Speaker): Area => ({
  files: [inDirectory(directory, ANYTHING)],
  excludeFiles: [],
});

export const textsIn = (value: unknown): readonly string[] =>
  pipe(Arr.ensure(value), Arr.filter(Predicate.isString));

export const areaIn = ({ directory }: Speaker, value: unknown): Area => {
  const { files, excludeFiles } = recordOf(value);
  const located = Arr.map((glob: string) => inDirectory(directory, glob));
  return { files: located(textsIn(files)), excludeFiles: located(textsIn(excludeFiles)) };
};

export const areaBelow = ({ directory }: Speaker, { files, excludeFiles }: Area): Area => {
  const located = Arr.map(belowDirectory(directory));
  return { files: located(files), excludeFiles: located(excludeFiles) };
};

const layersIn = (value: unknown): readonly Fields[] => {
  const { extends: extended = [], ...own } = recordOf(value);
  const [bases, names] = pipe(
    Arr.ensure(extended),
    Arr.partition(Result.liftPredicate(isRecord, identity)),
  );
  return [...pipe(bases, Arr.flatMap(layersIn)), { ...own, ...filled({ extends: names }) }];
};

export const overridesIn = ({ value }: Section): readonly unknown[] =>
  pipe(
    layersIn(value),
    Arr.flatMap(({ overrides = [] }) => Arr.ensure(overrides)),
  );

export const opened = (section: Section): readonly Section[] => {
  const { by, value } = section;
  if (!isRecord(value)) {
    return [section];
  }
  const wholes = pipe(
    layersIn(value),
    Arr.map((layer) => Rec.remove(layer, "overrides")),
    Arr.filter(Predicate.not(isNothing)),
    Arr.map((fields) => ({ by, area: wholeOf(by), value: fields })),
  );
  const scoped = pipe(
    overridesIn(section),
    Arr.map((override) => ({
      by,
      area: areaIn(by, override),
      value: { rules: recordOf(recordOf(override)["rules"]) },
    })),
  );
  return pipe(
    [...wholes, ...scoped],
    Option.liftPredicate(Arr.isReadonlyArrayNonEmpty),
    Option.getOrElse(() => [{ by, area: wholeOf(by), value: {} }]),
  );
};

export const fieldsIn = (
  sections: readonly Section[],
): Readonly<Record<string, readonly Section[]>> =>
  pipe(
    sections,
    Arr.flatMap(({ by, area, value }) =>
      pipe(
        Rec.toEntries(recordOf(value)),
        Arr.map(([name, given]) => ({ name, section: { by, area, value: given } })),
      ),
    ),
    Arr.groupBy(Struct.get("name")),
    Rec.map(Arr.map(({ section }) => section)),
  );
