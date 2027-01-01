import { Array as Arr, Option, String as Str, Struct, pipe } from "effect";

import type { Document, Handler, NodeIn, VisitKey } from "#/tree/index.ts";

import type { VisitedBy, Visitors } from "./rule.ts";

/** @hime5 vpa-treelint.visit.exit */
const EXIT = ":exit";

const isVisitedBy = <Data, Key extends VisitKey<Data>>(
  key: Key,
): ((node: NodeIn<Data>) => node is NodeIn<Data> & VisitedBy<Data, Key>) => {
  const type = Str.replace(EXIT, "")(key);
  return (node): node is NodeIn<Data> & VisitedBy<Data, Key> => node.type === type;
};

const handlerOf = <Data, Key extends VisitKey<Data>>(
  visitors: Pick<Visitors<Data>, Key>,
  key: Key,
): Option.Option<Handler<Data>> =>
  pipe(
    Option.fromNullishOr(visitors[key]),
    Option.map((visit): Handler<Data> => {
      const isVisited = isVisitedBy<Data, Key>(key);
      return (node) => {
        if (isVisited(node)) {
          visit(node);
        }
      };
    }),
  );

const handlersIn = <Data>(
  visitors: Visitors<Data>,
): ((key: VisitKey<Data>) => readonly Handler<Data>[]) => {
  const handlers = new Map(
    pipe(
      Struct.keys(visitors),
      Arr.map((key) => [key, Option.toArray(handlerOf<Data, typeof key>(visitors, key))]),
    ),
  );
  return (key) => handlers.get(key) ?? [];
};

export const visit = <Data>(document: Document<Data>, visitors: Visitors<Data>): void => {
  document.walk(handlersIn(visitors));
};
