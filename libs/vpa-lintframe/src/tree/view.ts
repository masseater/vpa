import { once } from "@r_masseater/quinvaro";
import { String as Str } from "effect";

import { aligned, fieldsOf, wordAt, wordBytes, wordsOf } from "#/addon/index.ts";

/** @hime5 vpa-lintframe.tree.view.buffer-start */
const BUFFER_START = 0;

/** @hime5 vpa-lintframe.tree.view.header-words */
const HEADER_WORDS = 4;

/** @hime5 vpa-lintframe.tree.view.header */
const HEADER = { nodeCount: 0, valueCount: 1, lineCount: 2, textLength: 3 } as const;

/** @hime5 vpa-lintframe.tree.view.node-words */
export const NODE_WORDS = 7;

/** @hime5 vpa-lintframe.tree.view.field */
export const FIELD = {
  kind: 0,
  start: 1,
  end: 2,
  parent: 3,
  firstChild: 4,
  nextSibling: 5,
  values: 6,
} as const;

/** @hime5 vpa-lintframe.tree.view.source-view */
export interface TreeView {
  readonly nodes: Uint32Array;
  readonly values: Uint32Array;
  readonly lineStarts: Uint32Array;
  readonly text: () => string;
  readonly slice: (start: number, end: number) => string;
}

/** @hime5 vpa-lintframe.tree.view.decoder */
const decoder = new TextDecoder("utf-8", { ignoreBOM: true });

export const treeView = (raw: Uint8Array): TreeView => {
  const buffer = aligned(raw);
  const words = wordsOf(buffer);
  const { nodeCount, valueCount, lineCount, textLength } = fieldsOf(
    words(BUFFER_START, HEADER_WORDS),
  )(HEADER);
  const valuesAt = HEADER_WORDS + nodeCount * NODE_WORDS;
  const linesAt = valuesAt + valueCount;
  const bytes = buffer.subarray((linesAt + lineCount) * wordBytes());
  const text = once(() => decoder.decode(bytes.subarray(BUFFER_START, textLength)));
  return {
    nodes: words(HEADER_WORDS, nodeCount * NODE_WORDS),
    values: words(valuesAt, valueCount),
    lineStarts: words(linesAt, lineCount),
    text,
    slice: (start, end): string => {
      if (end <= textLength && text().length === textLength) {
        return Str.slice(start, end)(text());
      }
      return decoder.decode(bytes.subarray(start, end));
    },
  };
};

export const fieldAt = ({ nodes }: TreeView, id: number, field: number): number =>
  wordAt(nodes)(id * NODE_WORDS + field);
