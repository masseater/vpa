import { Array as Arr, Option, pipe } from "effect";

import type { DataNode } from "./languages.ts";

/** @hime5 vpa-lintframe.readers.data.none */
const NONE = 0;

/** @hime5 vpa-lintframe.readers.data.next */
const NEXT = 1;

/** @hime5 vpa-lintframe.readers.data.pair */
export interface Pair {
  readonly name: string;
  readonly key: DataNode;
  readonly value: DataNode;
}

const isScalar = (node: DataNode): node is Extract<DataNode, { readonly type: "scalar" }> =>
  node.type === "scalar";

export const resolved = (node: DataNode): DataNode => {
  if (node.type === "alias") {
    return node.data.target;
  }
  return node;
};

export const scalarIn = (node: DataNode): Option.Option<string> =>
  pipe(
    Option.liftPredicate(resolved(node), isScalar),
    Option.map((scalar) => scalar.data.value),
  );

const pairOf = (pair: DataNode): Option.Option<Pair> =>
  pipe(
    Option.all({ key: Arr.get(pair.children, NONE), value: Arr.get(pair.children, NEXT) }),
    Option.flatMap(({ key, value }) =>
      pipe(
        scalarIn(key),
        Option.map((name) => ({ name, key, value })),
      ),
    ),
  );

export const pairsIn = (node: DataNode): readonly Pair[] =>
  pipe(
    resolved(node).children,
    Arr.filter(({ type }) => type === "pair"),
    Arr.map(pairOf),
    Arr.getSomes,
  );

export const fieldIn =
  (name: string) =>
  (node: DataNode): Option.Option<DataNode> =>
    pipe(
      pairsIn(node),
      Arr.findFirst((pair) => pair.name === name),
      Option.map(({ value }) => value),
    );

export const contentOf = (root: DataNode): Option.Option<DataNode> => Arr.head(root.children);
