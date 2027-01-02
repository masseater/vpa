import { Array as Arr, Formatter, Option, String as Str, identity, pipe } from "effect";

import { ANYTHING, SEPARATOR, patternsOf } from "./patterns.ts";

/** @hime5 vpa-presets.overlapping-globs.glob-state */
export interface GlobState {
  readonly id: number;
  readonly heads: readonly string[];
  readonly isMet: boolean;
  readonly isLost: boolean;
  readonly after: (char: string) => GlobState;
}

/** @hime5 vpa-presets.overlapping-globs.star */
export const STAR = "*";

/** @hime5 vpa-presets.overlapping-globs.directories */
const DIRECTORIES = "**/";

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

const isDone = (rest: string): boolean => Arr.contains(["", STAR, ANYTHING], rest);

const remembered = <Key, Value>(valueFor: (key: Key) => Value): ((key: Key) => Value) => {
  const known = new Map<Key, Value>();
  return (key) => known.getOrInsertComputed(key, valueFor);
};

export const globStates = (): ((globs: readonly string[]) => GlobState) => {
  const states = new Map<string, GlobState>();
  const stateOf = (rests: readonly string[]): GlobState =>
    states.getOrInsertComputed(Formatter.format(rests), () => ({
      id: states.size,
      heads: pipe(rests, Arr.map(headOf), Arr.dedupe),
      isMet: pipe(rests, Arr.some(isDone)),
      isLost: Arr.isReadonlyArrayEmpty(rests),
      after: remembered((char: string) => pipe(rests, Arr.flatMap(after(char)), settled, stateOf)),
    }));
  return (globs) => pipe(globs, Arr.flatMap(patternsOf), stateOf);
};
