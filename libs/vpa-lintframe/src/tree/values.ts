import { Array as Arr, Option, Predicate, Record as Rec, pipe } from "effect";

import { wordAt } from "#/addon/index.ts";
import type { KindTable, NodeIn, Shape } from "#/languages/index.ts";

import type { TreeView } from "./view.ts";

/** @hime5 vpa-lintframe.tree.values.value-words */
const VALUE_WORDS = 2;

/** @hime5 vpa-lintframe.tree.values.second */
const SECOND = 1;

/** @hime5 vpa-lintframe.tree.values.start */
const START = 0;

/** @hime5 vpa-lintframe.tree.values.set */
const SET = 1;

/** @hime5 vpa-lintframe.tree.values.absent */
const ABSENT = 4_294_967_295;

/** @hime5 vpa-lintframe.tree.values.value */
type Value = NodeIn<KindTable>["data"][string];

type Type = Shape[1][number][1];

/** @hime5 vpa-lintframe.tree.values.words */
interface Words {
  readonly first: number;
  readonly second: number;
}

/** @hime5 vpa-lintframe.tree.values.source */
export interface ValueSource {
  readonly view: TreeView;
  readonly nodeAt: (id: number) => NodeIn<KindTable>;
}

/** @hime5 vpa-lintframe.tree.values.number */
const numberWords = new Uint32Array(VALUE_WORDS);

/** @hime5 vpa-lintframe.tree.values.number-read */
const numberRead = new Float64Array(numberWords.buffer);

const numberOf = ({ first, second }: Words): number => {
  numberWords.set([first, second]);
  return numberRead.at(START) ?? Number.NaN;
};

const isAbsent = ({ first, second }: Words): boolean => first === ABSENT && second === ABSENT;

const valueOf = ({ view, nodeAt }: ValueSource, type: Type, words: Words): Value => {
  const { first, second } = words;
  if (typeof type === "object" && "optional" in type) {
    return pipe(
      Option.liftPredicate(words, Predicate.not(isAbsent)),
      Option.map((given) => valueOf({ view, nodeAt }, type.optional, given)),
      Option.getOrUndefined,
    );
  }
  switch (type) {
    case "number": {
      return numberOf(words);
    }
    case "flag": {
      return first === SET;
    }
    case "text": {
      return view.slice(first, first + second);
    }
    case "node": {
      return nodeAt(first);
    }
    default: {
      return type[first];
    }
  }
};

export const valuesAt = (
  source: ValueSource,
  [, values]: Shape,
  from: number,
): Readonly<Record<string, Value>> => {
  const word = wordAt(source.view.values);
  return pipe(
    values,
    Arr.map(([name, type], index): readonly [string, Value] => {
      const at = from + index * VALUE_WORDS;
      return [name, valueOf(source, type, { first: word(at), second: word(at + SECOND) })];
    }),
    Rec.fromEntries,
  );
};
