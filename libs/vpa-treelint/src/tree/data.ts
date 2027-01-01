import { Array as Arr, Option, String as Str, Struct, pipe } from "effect";

import type { Fields, NodeIn, NoData, NodeOf, TreeLanguage } from "./language.ts";

/** @hime5 vpa-treelint.data.none */
const NONE = 0;

/** @hime5 vpa-treelint.data.next */
const NEXT = 1;

/** @hime5 vpa-treelint.data.quote-width */
const QUOTE_WIDTH = {
  plain: 0,
  "single-quoted": 1,
  "double-quoted": 1,
  literal: 0,
  folded: 0,
} as const;

type Style = keyof typeof QUOTE_WIDTH;

/** @hime5 vpa-treelint.data.scalar-data */
interface ScalarData {
  readonly value: string;
  readonly style: Style;
}

/** @hime5 vpa-treelint.data.alias-data */
interface AliasData {
  readonly name: string;
  readonly target: DataNode;
}

/** @hime5 vpa-treelint.data.data-tree */
export interface DataTree {
  readonly document: NoData;
  readonly mapping: NoData;
  readonly pair: NoData;
  readonly sequence: NoData;
  readonly scalar: ScalarData;
  readonly alias: AliasData;
  readonly missing: NoData;
}

/** @hime5 vpa-treelint.data.data-node */
export type DataNode = NodeIn<DataTree>;

/** @hime5 vpa-treelint.data.pair */
export interface Pair {
  readonly name: string;
  readonly key: DataNode;
  readonly value: DataNode;
}

const noData = (): NoData => ({});

const styleOf = (code: number): Style =>
  pipe(
    Arr.get(Struct.keys(QUOTE_WIDTH), code),
    Option.getOrThrowWith(
      () => new RangeError(`The tree holds an unknown style with the code ${String(code)}`),
    ),
  );

const insideQuotes = (written: string, style: Style): string => {
  const width = QUOTE_WIDTH[style];
  return pipe(written, Str.slice(width, written.length - width));
};

const scalarData = ({ view, first, second, source }: Fields<DataTree>): ScalarData => {
  const style = styleOf(second);
  return {
    style,
    value: pipe(
      Option.liftPredicate(first, (place) => place !== NONE),
      Option.match({
        onNone: () => insideQuotes(source(), style),
        onSome: (place) => view.stringAt(place - NEXT),
      }),
    ),
  };
};

/** @hime5 vpa-treelint.data.language */
const DATA: TreeLanguage<DataTree> = {
  dataOf: {
    document: noData,
    mapping: noData,
    pair: noData,
    sequence: noData,
    scalar: scalarData,
    alias: ({ view, first, second, nodeAt }) => ({
      name: view.stringAt(first),
      get target(): DataNode {
        return nodeAt(second - NEXT);
      },
    }),
    missing: noData,
  },
};

export const data = (): typeof DATA => DATA;

const isScalar = (node: DataNode): node is NodeOf<DataTree, "scalar"> => node.type === "scalar";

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
