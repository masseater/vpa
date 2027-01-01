import { once } from "@r_masseater/quinvaro";
import {
  stringWords,
  wordBytes,
  aligned,
  fieldsOf,
  spanText,
  wordsOf,
} from "@r_masseater/vpa-lintframe/addon";
import { String as Str } from "effect";

/** @hime5 vpa-treelint.view.empty */
const EMPTY = 0;

/** @hime5 vpa-treelint.view.byte */
const BYTE = 1;

/** @hime5 vpa-treelint.view.utf8 */
const UTF8 = "utf8";

/** @hime5 vpa-treelint.view.header-words */
const HEADER_WORDS = 7;

/** @hime5 vpa-treelint.view.header */
const HEADER = {
  nodeCount: 0,
  stringCount: 1,
  lineCount: 2,
  textLength: 3,
  frontStart: 5,
  frontEnd: 6,
} as const;

/** @hime5 vpa-treelint.view.node-words */
export const NODE_WORDS = 8;

/** @hime5 vpa-treelint.view.field */
export const FIELD = {
  tag: 0,
  start: 1,
  end: 2,
  parent: 3,
  firstChild: 4,
  nextSibling: 5,
  first: 6,
  second: 7,
} as const;

/** @hime5 vpa-treelint.view.source-view */
export interface TreeView {
  readonly nodeCount: number;
  readonly nodes: Uint32Array;
  readonly lineStarts: Uint32Array;
  readonly text: () => string;
  readonly frontMatter: () => string;
  readonly slice: (start: number, end: number) => string;
  readonly stringAt: (index: number) => string;
}

/** @hime5 vpa-treelint.view.decoder */
const decoder = new TextDecoder(UTF8, { ignoreBOM: true });

const padded = (length: number): number => Math.ceil(length / wordBytes()) * wordBytes();

type Written = Pick<TreeView, "text" | "slice">;

const writtenIn = (bytes: Uint8Array): Written => {
  const text = once(() => decoder.decode(bytes));
  return {
    text,
    slice: (start, end): string => {
      if (text().length === bytes.length) {
        return Str.slice(start, end)(text());
      }
      return decoder.decode(bytes.subarray(start, end));
    },
  };
};

export const treeView = (raw: Uint8Array): TreeView => {
  const buffer = aligned(raw);
  const words = wordsOf(buffer);
  const { nodeCount, stringCount, lineCount, textLength, frontStart, frontEnd } = fieldsOf(
    words(EMPTY, HEADER_WORDS),
  )(HEADER);
  const stringsAt = HEADER_WORDS + nodeCount * NODE_WORDS;
  const linesAt = stringsAt + stringCount * stringWords();
  const textAt = (linesAt + lineCount) * wordBytes();
  const written = writtenIn(buffer.subarray(textAt, textAt + textLength));
  const blob = buffer.subarray(textAt + padded(textLength));
  const stringAt = spanText(words(stringsAt, stringCount * stringWords()))(blob, UTF8)(EMPTY, BYTE);
  return {
    nodeCount,
    nodes: words(HEADER_WORDS, nodeCount * NODE_WORDS),
    lineStarts: words(linesAt, lineCount),
    ...written,
    frontMatter: () => written.slice(frontStart, frontEnd),
    stringAt,
  };
};
