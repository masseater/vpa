import { once } from "@r_masseater/quinvaro";
import { Array as Arr, Option, String as Str, Struct, pipe } from "effect";

import type { NodeIn, NodeOf, TreeLanguage, TypeIn } from "./language.ts";
import { FIELD, NODE_WORDS } from "./view.ts";
import type { TreeView } from "./view.ts";

/** @hime5 vpa-treelint.document.none */
const NONE = 0;

/** @hime5 vpa-treelint.document.root */
const ROOT = 0;

/** @hime5 vpa-treelint.document.next */
const NEXT = 1;

/** @hime5 vpa-treelint.document.half */
const HALF = 0.5;

/** @hime5 vpa-treelint.document.line-break */
const LINE_BREAK = "\n";

/** @hime5 vpa-treelint.document.position */
export interface Position {
  readonly line: number;
  readonly column: number;
}

/** @hime5 vpa-treelint.document.span */
export interface Span {
  readonly start: number;
  readonly end: number;
}

export type VisitKey<Data> = TypeIn<Data> | `${TypeIn<Data>}:exit`;

export type Handler<Data> = (node: NodeIn<Data>) => void;

export interface Document<Data> {
  readonly root: NodeIn<Data>;
  readonly text: string;
  readonly lines: readonly string[];
  readonly frontMatter: string;
  readonly textOf: (span: Span) => string;
  readonly positionOf: (offset: number) => Position;
  readonly walk: (handlersOf: (key: VisitKey<Data>) => readonly Handler<Data>[]) => void;
}

interface Tree<Data> {
  readonly at: (id: number) => NodeIn<Data>;
  readonly typeAt: (id: number) => TypeIn<Data>;
  readonly field: (id: number, field: number) => number;
}

const childrenOf = <Data>(tree: Tree<Data>, id: number): readonly NodeIn<Data>[] => {
  const found: NodeIn<Data>[] = [];
  for (
    let child = tree.field(id, FIELD.firstChild);
    child !== NONE;
    child = tree.field(child - NEXT, FIELD.nextSibling)
  ) {
    found.push(tree.at(child - NEXT));
  }
  return found;
};

const parentOf = <Data>(tree: Tree<Data>, id: number): NodeIn<Data> | undefined =>
  pipe(
    Option.some(tree.field(id, FIELD.parent)),
    Option.filter((parent) => parent !== NONE),
    Option.map((parent) => tree.at(parent - NEXT)),
    Option.getOrUndefined,
  );

interface Place<Data> {
  readonly tree: Tree<Data>;
  readonly view: TreeView;
  readonly language: TreeLanguage<Data>;
  readonly id: number;
}

const nodeOf = <Data, Type extends TypeIn<Data>>(
  { tree, view, language, id }: Place<Data>,
  type: Type,
): NodeOf<Data, Type> => {
  const children = once(() => childrenOf(tree, id));
  const start = tree.field(id, FIELD.start);
  const end = tree.field(id, FIELD.end);
  const dataOf = Struct.get(language.dataOf, type);
  const data = once(() =>
    dataOf({
      view,
      first: tree.field(id, FIELD.first),
      second: tree.field(id, FIELD.second),
      source: () => view.slice(start, end),
      nodeAt: tree.at,
    }),
  );
  return {
    type,
    id,
    start,
    end,
    get parent(): NodeIn<Data> | undefined {
      return parentOf(tree, id);
    },
    get children(): readonly NodeIn<Data>[] {
      return children();
    },
    get data(): Data[Type] {
      return data();
    },
  };
};

const treeOf = <Data>(view: TreeView, language: TreeLanguage<Data>): Tree<Data> => {
  const made = new Map<number, NodeIn<Data>>();
  const types = Struct.keys(language.dataOf);
  const typeOf = (code: number): TypeIn<Data> =>
    pipe(
      Arr.get(types, code),
      Option.getOrThrowWith(
        () => new RangeError(`The tree holds an unknown node type with the code ${String(code)}`),
      ),
    );
  const tree: Tree<Data> = {
    field: (id, field) => view.nodes[id * NODE_WORDS + field] ?? NONE,
    typeAt: (id) => typeOf(tree.field(id, FIELD.tag)),
    at: (id) =>
      made.getOrInsertComputed(id, () => nodeOf({ tree, view, language, id }, tree.typeAt(id))),
  };
  return tree;
};

const callingIn = <Data>(
  tree: Tree<Data>,
  types: readonly TypeIn<Data>[],
  handlersOf: (type: TypeIn<Data>) => readonly Handler<Data>[],
): ((place: number) => void) => {
  const handlers = new Map(
    pipe(
      types,
      Arr.map((type) => [type, handlersOf(type)]),
    ),
  );
  return (place) => {
    for (const handler of handlers.get(tree.typeAt(place - NEXT)) ?? []) {
      handler(tree.at(place - NEXT));
    }
  };
};

const walkIn =
  <Data>(tree: Tree<Data>, types: readonly TypeIn<Data>[]): Document<Data>["walk"] =>
  (handlersOf) => {
    const enter = callingIn(tree, types, handlersOf);
    const leave = callingIn(tree, types, (type) => handlersOf(`${type}:exit`));
    const pending = [ROOT + NEXT];
    const visit = (place: number): void => {
      if (place > NONE) {
        enter(place);
        pending.push(-place, tree.field(place - NEXT, FIELD.firstChild));
      }
      if (place < NONE) {
        leave(-place);
        pending.push(tree.field(-place - NEXT, FIELD.nextSibling));
      }
    };
    while (Arr.isArrayNonEmpty(pending)) {
      visit(pending.pop() ?? NONE);
    }
  };

const lineOf = (lineStarts: Uint32Array, offset: number): number => {
  let line = NEXT;
  let below = lineStarts.length;
  while (line < below) {
    const middle = Math.floor((line + below) * HALF);
    if ((lineStarts[middle] ?? NONE) <= offset) {
      line = middle + NEXT;
    } else {
      below = middle;
    }
  }
  return line;
};

const positionIn =
  (view: TreeView) =>
  (offset: number): Position => {
    const line = lineOf(view.lineStarts, offset);
    const start = view.lineStarts[line - NEXT] ?? NONE;
    return { line, column: view.slice(start, offset).length + NEXT };
  };

export const documentOf = <Data>(view: TreeView, language: TreeLanguage<Data>): Document<Data> => {
  const tree = treeOf(view, language);
  const lines = once(() => Str.split(view.text(), LINE_BREAK));
  return {
    root: tree.at(ROOT),
    get text(): string {
      return view.text();
    },
    get lines(): readonly string[] {
      return lines();
    },
    get frontMatter(): string {
      return view.frontMatter();
    },
    textOf: ({ start, end }) => view.slice(start, end),
    positionOf: positionIn(view),
    walk: walkIn(tree, Struct.keys(language.dataOf)),
  };
};
