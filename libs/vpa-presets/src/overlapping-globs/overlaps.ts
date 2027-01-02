import {
  Array as Arr,
  Formatter,
  Option,
  Order as Ord,
  Record as Rec,
  String as Str,
  pipe,
} from "effect";

import { STAR, globStates } from "./glob-states.ts";
import type { GlobState } from "./glob-states.ts";
import { NO_NAMES, SEPARATOR } from "./patterns.ts";
import type { Area } from "./patterns.ts";

/** @hime5 vpa-presets.overlapping-globs.overlap */
export interface Overlap {
  readonly covering: readonly number[];
  readonly example: string;
}

/** @hime5 vpa-presets.overlapping-globs.area-state */
interface AreaState {
  readonly files: GlobState;
  readonly excludeFiles: GlobState;
}

/** @hime5 vpa-presets.overlapping-globs.point */
interface Point {
  readonly path: string;
  readonly segment: string;
  readonly areas: readonly AreaState[];
}

/** @hime5 vpa-presets.overlapping-globs.dot */
const DOT = ".";

/** @hime5 vpa-presets.overlapping-globs.letters */
const LETTERS = Str.split("abcdefghijklmnopqrstuvwxyz0123456789", "");

/** @hime5 vpa-presets.overlapping-globs.most-points */
const MOST_POINTS = 5000;

const isNamed = ({ segment }: Point): boolean => !Arr.contains(NO_NAMES, segment);

const charsAfter = (point: Point): readonly string[] => {
  const heads = pipe(
    point.areas,
    Arr.flatMap(({ files, excludeFiles }) => [...files.heads, ...excludeFiles.heads]),
    Arr.dedupe,
  );
  return [
    ...pipe(LETTERS, Arr.difference(heads), Arr.take(STAR.length)),
    ...pipe(heads, Arr.difference(["", SEPARATOR])),
    ...Arr.liftPredicate(() => isNamed(point))(SEPARATOR),
  ];
};

const isAwkward = ({ segment }: Point): boolean =>
  Str.startsWith(DOT)(segment) || Str.includes(`${DOT}${DOT}`)(segment);

const idsOf = (areas: readonly AreaState[]): string =>
  pipe(
    areas,
    Arr.map(({ files, excludeFiles }) => `${files.id}-${excludeFiles.id}`),
    Arr.join(" "),
  );

const nameOf = (point: Point): string => {
  const ids = idsOf(point.areas);
  if (isNamed(point)) {
    return `${isAwkward(point)} ${ids}`;
  }
  return `${point.segment}/ ${ids}`;
};

const segmentAfter = (segment: string, char: string): string => {
  if (char === SEPARATOR) {
    return "";
  }
  return `${segment}${char}`;
};

const stepFrom =
  ({ path, segment, areas }: Point) =>
  (char: string): Point => ({
    path: `${path}${char}`,
    segment: segmentAfter(segment, char),
    areas: pipe(
      areas,
      Arr.map(({ files, excludeFiles }) => ({
        files: files.after(char),
        excludeFiles: excludeFiles.after(char),
      })),
    ),
  });

const isLive = ({ areas }: Point): boolean =>
  pipe(
    areas,
    Arr.some(({ files }) => !files.isLost),
  );

const pointsFrom = (start: Point): readonly Point[] => {
  const points = [start];
  const seen = new Map<string, Point>();
  for (const point of points) {
    const name = nameOf(point);
    if (!seen.has(name) && seen.size < MOST_POINTS) {
      seen.set(name, point);
      const next = pipe(charsAfter(point), Arr.map(stepFrom(point)));
      points.push(...pipe(next, Arr.filter(isLive)));
    }
  }
  return [...seen.values()];
};

const overlapAt = ({ path, areas }: Point): Overlap => ({
  covering: pipe(
    areas,
    Arr.flatMap(({ files, excludeFiles }, index) =>
      Arr.liftPredicate(() => files.isMet && !excludeFiles.isMet)(index),
    ),
  ),
  example: path,
});

const overlapsFrom = (areas: readonly AreaState[]): Option.Option<readonly Overlap[]> => {
  const points = pointsFrom({ path: "", segment: "", areas });
  return pipe(
    points,
    Arr.filter(isNamed),
    Arr.sortWith(isAwkward, Ord.Boolean),
    Arr.map(overlapAt),
    Arr.filter(({ covering }) => Arr.isReadonlyArrayNonEmpty(covering)),
    Arr.groupBy(({ covering }) => Formatter.format(covering)),
    Rec.values,
    Arr.map(Arr.headNonEmpty),
    Option.liftPredicate(() => points.length < MOST_POINTS),
  );
};

export const overlapFinder = (): ((areas: readonly Area[]) => ReturnType<typeof overlapsFrom>) => {
  const stateOf = globStates();
  const found = new Map<string, ReturnType<typeof overlapsFrom>>();
  return (areas) => {
    const states = pipe(
      areas,
      Arr.map(({ files, excludeFiles }) => ({
        files: stateOf(files),
        excludeFiles: stateOf(excludeFiles),
      })),
    );
    return found.getOrInsertComputed(idsOf(states), () => overlapsFrom(states));
  };
};
