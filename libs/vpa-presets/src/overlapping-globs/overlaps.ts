import {
  Array as Arr,
  Formatter,
  Option,
  Order as Ord,
  Record as Rec,
  String as Str,
  identity,
  pipe,
} from "effect";

import { ANYTHING, NO_NAMES, SEPARATOR, patternsOf } from "./patterns.ts";
import type { Area } from "./patterns.ts";

/** @hime5 vpa-presets.overlapping-globs.overlap */
export interface Overlap {
  readonly covering: readonly number[];
  readonly example: string;
}

/** @hime5 vpa-presets.overlapping-globs.point */
interface Point {
  readonly path: string;
  readonly rests: Readonly<Record<string, readonly string[]>>;
}

/** @hime5 vpa-presets.overlapping-globs.star */
const STAR = "*";

/** @hime5 vpa-presets.overlapping-globs.directories */
const DIRECTORIES = "**/";

/** @hime5 vpa-presets.overlapping-globs.dot */
const DOT = ".";

/** @hime5 vpa-presets.overlapping-globs.letters */
const LETTERS = Str.split("abcdefghijklmnopqrstuvwxyz0123456789", "");

/** @hime5 vpa-presets.overlapping-globs.most-points */
const MOST_POINTS = 5000;

const inSegment = (char: string, rest: string): readonly string[] =>
  Arr.liftPredicate(() => char !== SEPARATOR)(rest);

const after =
  (char: string) =>
  (rest: string): readonly string[] => {
    if (rest === ANYTHING) {
      return [rest];
    }
    if (Str.startsWith(DIRECTORIES)(rest)) {
      const below = pipe(rest, Str.slice(DIRECTORIES.length), after(char));
      return [...below, ...inSegment(char, `${STAR}${SEPARATOR}${rest}`)];
    }
    if (Str.startsWith(STAR)(rest)) {
      return [...pipe(rest, Str.slice(STAR.length), after(char)), ...inSegment(char, rest)];
    }
    const below = Str.slice(char.length)(rest);
    return Arr.liftPredicate(() => Str.startsWith(char)(rest))(below);
  };

const settled = (rests: readonly string[]): readonly string[] => {
  if (Arr.contains(rests, ANYTHING)) {
    return [ANYTHING];
  }
  return pipe([...new Set(rests)], Arr.sortWith(identity, Str.Order));
};

const headOf = (rest: string): string =>
  pipe(
    [DIRECTORIES, STAR],
    Arr.findFirst((mark) => Str.startsWith(mark)(rest)),
    Option.match({
      onNone: () => Str.takeLeft(STAR.length)(rest),
      onSome: (mark) => headOf(Str.slice(mark.length)(rest)),
    }),
  );

const segmentOf = ({ path }: Point): string => Arr.lastNonEmpty(Str.split(path, SEPARATOR));

const isNamed = (point: Point): boolean => !Arr.contains(NO_NAMES, segmentOf(point));

const charsAfter = (point: Point): readonly string[] => {
  const heads = pipe(Rec.values(point.rests), Arr.flatten, Arr.map(headOf), Arr.dedupe);
  return [
    ...pipe(LETTERS, Arr.difference(heads), Arr.take(STAR.length)),
    ...pipe(heads, Arr.difference(["", SEPARATOR])),
    ...Arr.liftPredicate(() => isNamed(point))(SEPARATOR),
  ];
};

const isAwkward = (segment: string): boolean =>
  Str.startsWith(DOT)(segment) || Str.includes(`${DOT}${DOT}`)(segment);

const nameOf = (point: Point): string => {
  const segment = segmentOf(point);
  const open = Arr.liftPredicate(() => !isNamed(point))(segment);
  return Formatter.format([open, isAwkward(segment), point.rests]);
};

const pointsFrom = (start: Point, isLive: (rests: Point["rests"]) => boolean): readonly Point[] => {
  const points = [start];
  const seen = new Map<string, Point>();
  for (const point of points) {
    const name = nameOf(point);
    if (!seen.has(name) && seen.size < MOST_POINTS) {
      seen.set(name, point);
      const next = pipe(
        charsAfter(point),
        Arr.map((char) => ({
          path: `${point.path}${char}`,
          rests: pipe(
            point.rests,
            Rec.map((rests) => pipe(rests, Arr.flatMap(after(char)), settled)),
            Rec.filter(Arr.isReadonlyArrayNonEmpty),
          ),
        })),
      );
      points.push(
        ...pipe(
          next,
          Arr.filter(({ rests }) => isLive(rests)),
        ),
      );
    }
  }
  return [...seen.values()];
};

const isDone = (rest: string): boolean => Arr.contains(["", STAR, ANYTHING], rest);

export const overlapsOf = (areas: readonly Area[]): Option.Option<readonly Overlap[]> => {
  const lists = pipe(
    areas,
    Arr.flatMap(({ files, excludeFiles }) => [files, excludeFiles]),
  );
  const rests = Rec.fromIterableWith(lists, (globs) => [
    Arr.join(globs, " "),
    pipe(globs, Arr.flatMap(patternsOf)),
  ]);
  const points = pointsFrom({ path: "", rests }, (left) =>
    pipe(
      areas,
      Arr.some(({ files }) => Rec.has(left, Arr.join(files, " "))),
    ),
  );
  const overlapAt = (point: Point): Overlap => {
    const isMet = (globs: readonly string[]): boolean =>
      pipe(point.rests[Arr.join(globs, " ")] ?? [], Arr.some(isDone));
    return {
      covering: pipe(
        areas,
        Arr.flatMap(({ files, excludeFiles }, index) =>
          Arr.liftPredicate(() => isMet(files) && !isMet(excludeFiles))(index),
        ),
      ),
      example: point.path,
    };
  };
  return pipe(
    points,
    Arr.filter(isNamed),
    Arr.sortWith((point) => isAwkward(segmentOf(point)), Ord.Boolean),
    Arr.map(overlapAt),
    Arr.filter(({ covering }) => Arr.isReadonlyArrayNonEmpty(covering)),
    Arr.groupBy(({ covering }) => Formatter.format(covering)),
    Rec.values,
    Arr.map(Arr.headNonEmpty),
    Option.liftPredicate(() => points.length < MOST_POINTS),
  );
};
