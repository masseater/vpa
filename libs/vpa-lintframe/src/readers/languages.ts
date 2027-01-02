import { nativeLanguage } from "#/languages/index.ts";
import type { defineRule } from "#/tree/index.ts";

/** @hime5 vpa-lintframe.readers.languages.data-kinds */
const DATA_KINDS = {
  document: {},
  mapping: {},
  pair: {},
  sequence: {},
  scalar: {
    style: ["plain", "singleQuoted", "doubleQuoted", "literal", "folded"],
    value: "text",
  },
  alias: { name: "text", target: "node" },
  missing: {},
} as const;

/** @hime5 vpa-lintframe.readers.languages.link-forms */
const LINK_FORMS = ["inline", "reference", "collapsed", "shortcut", "autolink", "email"] as const;

/** @hime5 vpa-lintframe.readers.languages.link-values */
const LINK_VALUES = {
  link: LINK_FORMS,
  destination: "text",
  title: "text",
  label: "text",
} as const;

/** @hime5 vpa-lintframe.readers.languages.markdown-kinds */
const MARKDOWN_KINDS = {
  document: { frontMatter: { optional: "text" } },
  paragraph: {},
  heading: { level: "number", setext: "flag" },
  blockQuote: {},
  codeBlock: { fenced: "flag", info: "text" },
  htmlBlock: {},
  list: { ordered: "flag", start: { optional: "number" } },
  listItem: {},
  footnoteDefinition: { label: "text" },
  table: {},
  tableHead: {},
  tableRow: {},
  tableCell: {},
  emphasis: {},
  strong: {},
  strikethrough: {},
  link: LINK_VALUES,
  image: LINK_VALUES,
  text: { value: "text" },
  code: { value: "text" },
  html: {},
  inlineHtml: {},
  softBreak: {},
  hardBreak: {},
  thematicBreak: {},
  math: { display: "flag" },
  mathBlock: {},
  footnoteReference: { label: "text" },
  taskListMarker: { checked: "flag" },
  other: {},
} as const;

export type DataKinds = typeof DATA_KINDS;

export type DataContext = Parameters<Parameters<typeof defineRule<DataKinds>>[0]["createOnce"]>[0];

export type DataFile = ReturnType<DataContext["filesIn"]>[number];

export type DataNode = DataFile["sourceCode"]["ast"];

type DataLanguage = ReturnType<typeof nativeLanguage<DataKinds>>;

type MarkdownLanguage = ReturnType<typeof nativeLanguage<typeof MARKDOWN_KINDS>>;

/** @hime5 vpa-lintframe.readers.languages.json */
const JSON_FILES: DataLanguage = nativeLanguage({
  native: import.meta.url,
  name: "json",
  extensions: ["json", "jsonc"],
  kinds: DATA_KINDS,
});

/** @hime5 vpa-lintframe.readers.languages.yaml */
const YAML_FILES: DataLanguage = nativeLanguage({
  native: import.meta.url,
  name: "yaml",
  extensions: ["yaml", "yml"],
  kinds: DATA_KINDS,
});

/** @hime5 vpa-lintframe.readers.languages.markdown */
const MARKDOWN_FILES: MarkdownLanguage = nativeLanguage({
  native: import.meta.url,
  name: "markdown",
  extensions: ["md"],
  kinds: MARKDOWN_KINDS,
});

export const json = (): DataLanguage => JSON_FILES;

export const yaml = (): DataLanguage => YAML_FILES;

export const markdown = (): MarkdownLanguage => MARKDOWN_FILES;
