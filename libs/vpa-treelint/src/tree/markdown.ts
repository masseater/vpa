import { Array as Arr, Option, pipe } from "effect";

import type { Fields, NoData, TreeLanguage } from "./language.ts";

/** @hime5 vpa-treelint.markdown.none */
const NONE = 0;

/** @hime5 vpa-treelint.markdown.next */
const NEXT = 1;

/** @hime5 vpa-treelint.markdown.set */
const SET = 1;

/** @hime5 vpa-treelint.markdown.title */
const TITLE = 1;

/** @hime5 vpa-treelint.markdown.label */
const LABEL = 2;

/** @hime5 vpa-treelint.markdown.link-kinds */
const LINK_KINDS = ["inline", "reference", "collapsed", "shortcut", "autolink", "email"] as const;

type LinkKind = (typeof LINK_KINDS)[number];

/** @hime5 vpa-treelint.markdown.text-data */
interface TextData {
  readonly text: string;
}

/** @hime5 vpa-treelint.markdown.label-data */
interface LabelData {
  readonly label: string;
}

/** @hime5 vpa-treelint.markdown.link-data */
interface LinkData extends LabelData {
  readonly link: LinkKind;
  readonly destination: string;
  readonly title: string;
}

/** @hime5 vpa-treelint.markdown.markdown-data */
export interface MarkdownData {
  readonly heading: { readonly level: number; readonly setext: boolean };
  readonly codeBlock: { readonly fenced: boolean; readonly info: string };
  readonly list: { readonly ordered: boolean; readonly start?: number };
  readonly link: LinkData;
  readonly image: LinkData;
  readonly text: TextData;
  readonly code: TextData;
  readonly footnoteDefinition: LabelData;
  readonly footnoteReference: LabelData;
  readonly math: { readonly display: boolean };
  readonly taskListMarker: { readonly checked: boolean };
  readonly document: NoData;
  readonly paragraph: NoData;
  readonly blockQuote: NoData;
  readonly htmlBlock: NoData;
  readonly listItem: NoData;
  readonly table: NoData;
  readonly tableHead: NoData;
  readonly tableRow: NoData;
  readonly tableCell: NoData;
  readonly emphasis: NoData;
  readonly strong: NoData;
  readonly strikethrough: NoData;
  readonly html: NoData;
  readonly inlineHtml: NoData;
  readonly softBreak: NoData;
  readonly hardBreak: NoData;
  readonly thematicBreak: NoData;
  readonly mathBlock: NoData;
  readonly other: NoData;
}

const linkKindOf = (code: number): LinkKind =>
  pipe(
    Arr.get(LINK_KINDS, code),
    Option.getOrThrowWith(
      () => new RangeError(`The tree holds an unknown link kind with the code ${String(code)}`),
    ),
  );

const linkData = ({ view, first, second }: Fields<MarkdownData>): LinkData => ({
  link: linkKindOf(first),
  destination: view.stringAt(second),
  title: view.stringAt(second + TITLE),
  label: view.stringAt(second + LABEL),
});

const listData = ({ first, second }: Fields<MarkdownData>): MarkdownData["list"] => ({
  ordered: first === SET,
  ...pipe(
    Option.liftPredicate(second, (value) => value !== NONE),
    Option.match({
      onNone: () => ({}),
      onSome: (value) => ({ start: value - NEXT }),
    }),
  ),
});

const textData = ({ view, first, source }: Fields<MarkdownData>): MarkdownData["text"] => ({
  text: pipe(
    Option.liftPredicate(first, (place) => place !== NONE),
    Option.match({
      onNone: source,
      onSome: (place) => view.stringAt(place - NEXT),
    }),
  ),
});

const labelData = ({ view, first }: Fields<MarkdownData>): MarkdownData["footnoteReference"] => ({
  label: view.stringAt(first),
});

const noData = (): NoData => ({});

/** @hime5 vpa-treelint.markdown.language */
const MARKDOWN: TreeLanguage<MarkdownData> = {
  dataOf: {
    document: noData,
    paragraph: noData,
    heading: ({ first, second }) => ({ level: first, setext: second === SET }),
    blockQuote: noData,
    codeBlock: ({ view, first, second }) => ({
      fenced: first === SET,
      info: view.stringAt(second),
    }),
    htmlBlock: noData,
    list: listData,
    listItem: noData,
    footnoteDefinition: labelData,
    table: noData,
    tableHead: noData,
    tableRow: noData,
    tableCell: noData,
    emphasis: noData,
    strong: noData,
    strikethrough: noData,
    link: linkData,
    image: linkData,
    text: textData,
    code: textData,
    html: noData,
    inlineHtml: noData,
    softBreak: noData,
    hardBreak: noData,
    thematicBreak: noData,
    math: ({ first }) => ({ display: first === SET }),
    mathBlock: noData,
    footnoteReference: labelData,
    taskListMarker: ({ first }) => ({ checked: first === SET }),
    other: noData,
  },
};

export const markdown = (): typeof MARKDOWN => MARKDOWN;
