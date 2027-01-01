import { Array as Arr, Formatter, Record as Rec, String as Str, Struct, pipe } from "effect";

import { listed, problem } from "./problem.ts";
import type { Problem } from "./problem.ts";

/** @hime5 vpa-presets.compose.choice */
export interface Choice {
  readonly file: string;
  readonly directory: string;
  readonly name: string;
  readonly value: unknown;
}

const isSplit = (choices: readonly Choice[]): boolean => {
  const [, ...others] = pipe(choices, Arr.map(Struct.get("value")), Arr.dedupe);
  return Arr.isArrayNonEmpty(others);
};

const splitProblem = (choices: readonly Choice[]): Problem => {
  const name = pipe(choices, Arr.map(Struct.get("name")), listed);
  const places = pipe(
    choices,
    Arr.map(({ file, value }) => `${file} は ${Formatter.format(value)}`),
    Arr.sortBy(Str.Order),
  );
  return problem(`presets › ${name} の引数が食い違う`, ...places, "どちらかを消すか、同じにする");
};

export const disagreedAmong = (choices: readonly Choice[]): readonly Problem[] =>
  pipe(
    choices,
    Arr.groupBy(({ directory, name }) => `${directory}\0${name}`),
    Rec.values,
    Arr.filter(isSplit),
    Arr.map(splitProblem),
  );
