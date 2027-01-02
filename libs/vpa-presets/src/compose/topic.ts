import { Array as Arr, MutableHashMap, Option, Predicate, Record as Rec, pipe } from "effect";

import { EVERYWHERE, isEverywhere } from "#/compose/overlapping-globs/index.ts";
import type { Area } from "#/compose/overlapping-globs/index.ts";

import { areaBelow, filled, joined, nested, recordOf } from "./section.ts";
import type { Speaker } from "./speaker.ts";

/** @hime5 vpa-presets.compose.line */
export interface Line {
  readonly by: Speaker;
  readonly area: Area;
  readonly value: unknown;
  readonly isWeak: boolean;
}

/** @hime5 vpa-presets.compose.spot */
export interface Spot {
  readonly place: readonly string[];
  readonly isRuled: boolean;
}

/** @hime5 vpa-presets.compose.topic */
export interface Topic {
  readonly path: readonly string[];
  readonly lines: readonly Line[];
  readonly isRuled: boolean;
  readonly shownFor: (line: Line) => unknown;
  readonly adviceFor: (lines: readonly Line[]) => unknown;
  readonly partsFrom: (written: readonly Line[]) => readonly unknown[];
}

interface Group<Name> {
  readonly names: readonly Name[];
  readonly lines: readonly Line[];
}

interface Listing<Name> extends Spot {
  readonly names: readonly Name[];
  readonly linesFor: (name: Name) => readonly Line[];
  readonly partsFor: (group: Group<Name>, written: readonly Line[]) => readonly unknown[];
}

/** @hime5 vpa-presets.compose.unlisted */
export const UNLISTED = "unlisted";

/** @hime5 vpa-presets.compose.layered-keys */
const LAYERED_KEYS = ["fu4", "h56m", "hime5", "wism", "y8"];

/** @hime5 vpa-presets.compose.layered-fields */
const LAYERED_FIELDS = ["ignores", "rules"];

export const lineOf = (by: Speaker, value: unknown, area: Area = EVERYWHERE): Line => ({
  by,
  area,
  value,
  isWeak: false,
});

const settingsIn = (area: Area, settings: unknown): unknown => {
  if (isEverywhere(area)) {
    return settings;
  }
  return { overrides: [{ ...filled({ ...area }), ...recordOf(settings) }] };
};

export const partAt = (place: readonly string[], value: unknown, line: Line): unknown => {
  const [key, ...below] = place;
  if (Predicate.isUndefined(key)) {
    return value;
  }
  const settings = settingsIn(line.area, nested(below, value));
  const isLayered =
    Arr.contains(LAYERED_KEYS, key) &&
    Arr.isArrayNonEmpty(Arr.intersection(below, LAYERED_FIELDS)) &&
    !line.by.isRepository;
  if (isLayered) {
    return { [key]: { extends: [settings] } };
  }
  return { [key]: settings };
};

export const writtenAmong = (lines: readonly Line[]): readonly Line[] => {
  const spoken = pipe(
    lines,
    Arr.filter(({ isWeak, area }) => !isWeak && Arr.isReadonlyArrayNonEmpty(area.files)),
  );
  return pipe(
    spoken,
    Arr.findLastIndex(({ area }) => isEverywhere(area)),
    Option.match({ onNone: () => spoken, onSome: (start) => Arr.drop(spoken, start) }),
  );
};

export const topicOf = ({ place, isRuled }: Spot, { names, lines }: Group<string>): Topic => {
  const partOf = (line: Line): unknown =>
    partAt(
      place,
      Rec.fromIterableWith(names, (name) => [name, line.value]),
      line,
    );
  return {
    path: [...place, Arr.join(names, "、")],
    lines,
    isRuled,
    shownFor: ({ value }) => value,
    adviceFor: (own) =>
      pipe(
        own,
        Arr.map((line) => ({ ...line, area: areaBelow(line.by, line.area) })),
        writtenAmong,
        Arr.map(partOf),
        joined,
      ),
    partsFrom: Arr.map(partOf),
  };
};

export const groupsOf = <Name>(
  names: readonly Name[],
  linesFor: (name: Name) => readonly Line[],
): readonly Group<Name>[] => {
  const groups = MutableHashMap.empty<readonly Line[], readonly Name[]>();
  for (const name of names) {
    const lines = linesFor(name);
    const same = pipe(
      MutableHashMap.get(groups, lines),
      Option.getOrElse((): readonly Name[] => []),
    );
    MutableHashMap.set(groups, lines, [...same, name]);
  }
  return pipe(
    Arr.fromIterable(groups),
    Arr.map(([lines, same]) => ({ names: same, lines })),
  );
};

export const itemTopics = <Name>(listing: Listing<Name>): readonly Topic[] => {
  const { place, isRuled, linesFor, partsFor } = listing;
  return pipe(
    groupsOf(Arr.dedupe(listing.names), linesFor),
    Arr.map((group) => ({
      path: place,
      lines: group.lines,
      isRuled,
      shownFor: ({ value }) =>
        pipe(
          group.names,
          Arr.filter(() => value !== UNLISTED),
        ),
      adviceFor: () => nested(place, group.names),
      partsFrom: (written) => partsFor(group, written),
    })),
  );
};
