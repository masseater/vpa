import { Array as Arr, Option, Predicate, Record as Rec, pipe } from "effect";

import { wordAt } from "#/addon/index.ts";
import type { KindTable, NodeIn, Shape } from "#/languages/index.ts";

import type { TreeView } from "./view.ts";

/** @hime5 vpa-lintframe.tree.values.value-words */
const VALUE_WORDS = 2;

/** @hime5 vpa-lintframe.tree.values.word-after */
const WORD_AFTER = 1;

/** @hime5 vpa-lintframe.tree.values.start */
const START = 0;

/** @hime5 vpa-lintframe.tree.values.set */
const SET = 1;

/** @hime5 vpa-lintframe.tree.values.absent */
const ABSENT = 4_294_967_295;

/** @hime5 vpa-lintframe.tree.values.node-value */
type NodeValue = NodeIn<KindTable>["data"][string];

type Type = Shape[1][number][1];

type PlainType = Exclude<Type, { readonly optional: unknown }>;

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

const numberOf = ({ first, second }: Words): number =>
  new Float64Array(Uint32Array.of(first, second).buffer).at(START) ?? Number.NaN;

const isAbsent = ({ first, second }: Words): boolean => first === ABSENT && second === ABSENT;

const plainOf = (
  { view, nodeAt }: ValueSource,
  type: PlainType,
  words: Words,
): Option.Option<NodeValue> => {
  const { first, second } = words;
  switch (type) {
    case "number": {
      return Option.some(numberOf(words));
    }
    case "flag": {
      return Option.some(first === SET);
    }
    case "text": {
      return Option.some(view.slice(first, first + second));
    }
    case "node": {
      return Option.some(nodeAt(first));
    }
    default: {
      return Option.fromUndefinedOr(type[first]);
    }
  }
};

const valueOf = (source: ValueSource, type: Type, words: Words): Option.Option<NodeValue> => {
  if (typeof type === "object" && "optional" in type) {
    return pipe(
      Option.liftPredicate(words, Predicate.not(isAbsent)),
      Option.flatMap((given) => plainOf(source, type.optional, given)),
    );
  }
  return plainOf(source, type, words);
};

export const valuesAt = (
  source: ValueSource,
  [, values]: Shape,
  from: number,
): Readonly<Record<string, NodeValue>> => {
  const word = wordAt(source.view.values);
  return pipe(
    values,
    Arr.map(([name, type], index): readonly [string, NodeValue] => {
      const at = from + index * VALUE_WORDS;
      const value = valueOf(source, type, { first: word(at), second: word(at + WORD_AFTER) });
      return [name, Option.getOrUndefined(value)];
    }),
    Rec.fromEntries,
  );
};
