import { once } from "@r_masseater/quinvaro";
import { Array as Arr, Option, String as Str, pipe } from "effect";

import type { KindTable, NodeIn, Shape, TypeIn } from "#/languages/index.ts";

import { valuesAt } from "./values.ts";
import { FIELD, fieldAt } from "./view.ts";
import type { TreeView } from "./view.ts";

/** @hime5 vpa-lintframe.tree.document.no-node */
const NO_NODE = 0;

/** @hime5 vpa-lintframe.tree.document.text-start */
const TEXT_START = 0;

/** @hime5 vpa-lintframe.tree.document.root */
const ROOT = 0;

/** @hime5 vpa-lintframe.tree.document.id-base */
const ID_BASE = 1;

/** @hime5 vpa-lintframe.tree.document.line-base */
const LINE_BASE = 1;

/** @hime5 vpa-lintframe.tree.document.midway */
const MIDWAY = 0.5;

/** @hime5 vpa-lintframe.tree.document.line-break */
const LINE_BREAK = "\n";

/** @hime5 vpa-lintframe.tree.document.position */
export interface Position {
  readonly line: number;
  readonly column: number;
}

/** @hime5 vpa-lintframe.tree.document.span */
export interface Span {
  readonly start: number;
  readonly end: number;
}

export type VisitKey<Table> = TypeIn<Table> | `${TypeIn<Table>}:exit`;

export type Handler<Table extends KindTable> = (node: NodeIn<Table>) => void;

export interface SourceCode<Table extends KindTable> {
  readonly ast: NodeIn<Table>;
  readonly text: string;
  readonly lines: readonly string[];
  readonly getText: (span?: Span) => string;
  readonly getAncestors: (node: NodeIn<Table>) => readonly NodeIn<Table>[];
  readonly positionOf: (offset: number) => Position;
}

export interface Document<Table extends KindTable> {
  readonly key: string;
  readonly source: SourceCode<Table>;
  readonly walk: (handlersOf: (key: string) => readonly Handler<Table>[]) => void;
}

/** @hime5 vpa-lintframe.tree.document.any-node */
type AnyNode = NodeIn<KindTable>;

/** @hime5 vpa-lintframe.tree.document.tree */
interface Tree {
  readonly view: TreeView;
  readonly shapes: readonly Shape[];
  readonly at: (id: number) => AnyNode;
  readonly shapeAt: (id: number) => Shape;
}

const childrenOf = ({ view, at }: Tree, id: number): readonly AnyNode[] => {
  const found: AnyNode[] = [];
  for (
    let child = fieldAt(view, id, FIELD.firstChild);
    child !== NO_NODE;
    child = fieldAt(view, child - ID_BASE, FIELD.nextSibling)
  ) {
    found.push(at(child - ID_BASE));
  }
  return found;
};

const parentOf = ({ view, at }: Tree, id: number): Option.Option<AnyNode> =>
  pipe(
    Option.some(fieldAt(view, id, FIELD.parent)),
    Option.filter((parent) => parent !== NO_NODE),
    Option.map((parent) => at(parent - ID_BASE)),
  );

const nodeOf = (tree: Tree, id: number): AnyNode => {
  const { view, at } = tree;
  const shape = tree.shapeAt(id);
  const [type] = shape;
  const children = once(() => childrenOf(tree, id));
  const data = once(() => valuesAt({ view, nodeAt: at }, shape, fieldAt(view, id, FIELD.values)));
  return {
    type,
    id,
    start: fieldAt(view, id, FIELD.start),
    end: fieldAt(view, id, FIELD.end),
    get parent(): AnyNode | undefined {
      return Option.getOrUndefined(parentOf(tree, id));
    },
    get children(): readonly AnyNode[] {
      return children();
    },
    get data(): AnyNode["data"] {
      return data();
    },
  };
};

const treeOf = (view: TreeView, shapes: readonly Shape[]): Tree => {
  const made = new Map<number, AnyNode>();
  const tree: Tree = {
    view,
    shapes,
    shapeAt: (id) => {
      const code = fieldAt(view, id, FIELD.kind);
      return pipe(
        Arr.get(shapes, code),
        Option.getOrThrowWith(
          () => new RangeError(`木に、言語が挙げていない種類の節がある: ${String(code)}`),
        ),
      );
    },
    at: (id) => made.getOrInsertComputed(id, () => nodeOf(tree, id)),
  };
  return tree;
};

const callingIn = (
  tree: Tree,
  handlersOf: (type: string) => readonly Handler<KindTable>[],
): ((place: number) => void) => {
  const handlers = pipe(
    tree.shapes,
    Arr.map(([type]) => handlersOf(type)),
  );
  return (place) => {
    const id = place - ID_BASE;
    for (const handler of handlers[fieldAt(tree.view, id, FIELD.kind)] ?? []) {
      handler(tree.at(id));
    }
  };
};

const walkIn =
  (tree: Tree): Document<KindTable>["walk"] =>
  (handlersOf) => {
    const enter = callingIn(tree, handlersOf);
    const leave = callingIn(tree, (type) => handlersOf(`${type}:exit`));
    const pending = [ROOT + ID_BASE];
    const visit = (place: number): void => {
      if (place > NO_NODE) {
        enter(place);
        pending.push(-place, fieldAt(tree.view, place - ID_BASE, FIELD.firstChild));
      }
      if (place < NO_NODE) {
        leave(-place);
        pending.push(fieldAt(tree.view, -place - ID_BASE, FIELD.nextSibling));
      }
    };
    while (Arr.isArrayNonEmpty(pending)) {
      visit(pending.pop() ?? NO_NODE);
    }
  };

const lineOf = (lineStarts: Uint32Array, offset: number): number => {
  let line = LINE_BASE;
  let below = lineStarts.length;
  while (line < below) {
    const middle = Math.floor((line + below) * MIDWAY);
    if ((lineStarts[middle] ?? TEXT_START) <= offset) {
      line = middle + LINE_BASE;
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
    const start = view.lineStarts[line - LINE_BASE] ?? TEXT_START;
    return { line, column: view.slice(start, offset).length + LINE_BASE };
  };

const ancestorsOf = (node: AnyNode): readonly AnyNode[] =>
  pipe(
    Arr.unfold(node, ({ parent }) =>
      pipe(
        Option.fromUndefinedOr(parent),
        Option.map((above) => [above, above] as const),
      ),
    ),
    Arr.reverse,
  );

/** @hime5 vpa-lintframe.tree.document.read-tree */
interface ReadTree {
  readonly key: string;
  readonly view: TreeView;
  readonly shapes: readonly Shape[];
}

export const documentOf = ({ key, view, shapes }: ReadTree): Document<KindTable> => {
  const tree = treeOf(view, shapes);
  const lines = once(() => Str.split(view.text(), LINE_BREAK));
  return {
    key,
    source: {
      ast: tree.at(ROOT),
      get text(): string {
        return view.text();
      },
      get lines(): readonly string[] {
        return lines();
      },
      getText: (span): string =>
        pipe(
          Option.fromUndefinedOr(span),
          Option.match({ onNone: view.text, onSome: ({ start, end }) => view.slice(start, end) }),
        ),
      getAncestors: ancestorsOf,
      positionOf: positionIn(view),
    },
    walk: walkIn(tree),
  };
};
