import { once } from "@r_masseater/quinvaro";
import { Array as Arr, Option, String as Str, pipe } from "effect";

import type { KindTable, NodeIn, Shape, TypeIn } from "#/languages/index.ts";

import { valuesAt } from "./values.ts";
import { FIELD, fieldAt } from "./view.ts";
import type { TreeView } from "./view.ts";

/** @hime5 vpa-lintframe.tree.document.none */
const NONE = 0;

/** @hime5 vpa-lintframe.tree.document.root */
const ROOT = 0;

/** @hime5 vpa-lintframe.tree.document.next */
const NEXT = 1;

/** @hime5 vpa-lintframe.tree.document.half */
const HALF = 0.5;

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
    child !== NONE;
    child = fieldAt(view, child - NEXT, FIELD.nextSibling)
  ) {
    found.push(at(child - NEXT));
  }
  return found;
};

const parentOf = ({ view, at }: Tree, id: number): AnyNode | undefined =>
  pipe(
    Option.some(fieldAt(view, id, FIELD.parent)),
    Option.filter((parent) => parent !== NONE),
    Option.map((parent) => at(parent - NEXT)),
    Option.getOrUndefined,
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
      return parentOf(tree, id);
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
    const id = place - NEXT;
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
    const pending = [ROOT + NEXT];
    const visit = (place: number): void => {
      if (place > NONE) {
        enter(place);
        pending.push(-place, fieldAt(tree.view, place - NEXT, FIELD.firstChild));
      }
      if (place < NONE) {
        leave(-place);
        pending.push(fieldAt(tree.view, -place - NEXT, FIELD.nextSibling));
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
