import { Array as Arr, Option, Predicate, Record as Rec, pipe } from "effect";

import type { Place } from "#/misfit/index.ts";

import { overrideEntries, ruleEntries } from "./entries.ts";
import type { WrittenEntry } from "./entries.ts";
import type { Layer } from "./layers.ts";
import type { RuleOptions } from "./settings.ts";

/**
 * @hime5 vpa-lintframe.written-options.written-options
 * @internal
 */
export interface WrittenOptions {
  readonly id: string;
  readonly options: RuleOptions;
  readonly at: Place;
}

/**
 * @hime5 vpa-lintframe.written-options.no-options
 * @internal
 */
export const NO_OPTIONS: RuleOptions = {};

/** @hime5 vpa-lintframe.written-options.place-in-entry */
const PLACE_IN_ENTRY = 1;

const isOn = ({ entry }: WrittenEntry): boolean => entry !== "off";

const isBare = ({ entry }: WrittenEntry): boolean => entry === "error";

const givenWith = ({ id, entry, at }: WrittenEntry): Option.Option<WrittenOptions> => {
  if (Predicate.isString(entry)) {
    return Option.none();
  }
  const [, options] = entry;
  return Option.some({ id, options, at: [...at, PLACE_IN_ENTRY] });
};

const firstOfEachId = (entries: readonly WrittenEntry[]): readonly WrittenEntry[] =>
  pipe(
    entries,
    Arr.groupBy(({ id }) => id),
    Rec.values,
    Arr.map(Arr.headNonEmpty),
  );

/** @internal */
export const writtenOptions = <Rule, Own>(
  layers: readonly Layer<Rule, Own>[],
): readonly WrittenOptions[] => {
  const rules = ruleEntries(layers);
  const overrides = overrideEntries(layers);
  const given = pipe([...rules, ...overrides], Arr.map(givenWith), Arr.getSomes);
  const turnedOn = pipe(rules, Arr.filter(isOn));
  const turnedOnAgain = pipe(overrides, Arr.filter(isBare));
  const bare = pipe(
    firstOfEachId([...turnedOn, ...turnedOnAgain]),
    Arr.filter(isBare),
    Arr.map(({ id, at }) => ({ id, at, options: NO_OPTIONS })),
  );
  return [...given, ...bare];
};
