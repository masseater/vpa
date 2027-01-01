import { Array as Arr, Effect, Option, pipe } from "effect";

import { data, documentOf, markdown, treeView } from "#/tree/index.ts";
import type { DataTree, Document, MarkdownData } from "#/tree/index.ts";

import { addon, callTreelint } from "./addon.ts";
import type { Fix, Problem, ReadOutput, ToolError, WrittenFixes } from "./addon.ts";

export type { Fix, ToolError } from "./addon.ts";

/** @hime5 vpa-treelint.read-trees.markdown */
const MARKDOWN = "markdown";

/** @hime5 vpa-treelint.read-trees.languages */
export interface Languages {
  readonly data: DataTree;
  readonly markdown: MarkdownData;
}

export interface OpenedAs<Reads extends keyof Languages> {
  readonly reads: Reads;
  readonly document: Document<Languages[Reads]>;
}

/** @hime5 vpa-treelint.read-trees.opened */
export type Opened = { readonly [Reads in keyof Languages]: OpenedAs<Reads> }[keyof Languages];

/** @hime5 vpa-treelint.read-trees.tree-file */
export interface TreeFile {
  readonly path: string;
  readonly written: string;
  readonly problem: Option.Option<Problem>;
  readonly opened: Option.Option<Opened>;
}

const openedOf =
  (language: string) =>
  (tree: Uint8Array): Opened => {
    const view = treeView(tree);
    if (language === MARKDOWN) {
      return { reads: "markdown", document: documentOf(view, markdown()) };
    }
    return { reads: "data", document: documentOf(view, data()) };
  };

const treeFileOf = ({ path, language, text = "", tree, problem }: ReadOutput): TreeFile => ({
  path,
  written: text,
  problem: Option.fromNullishOr(problem),
  opened: pipe(Option.fromNullishOr(tree), Option.map(openedOf(language))),
});

/** @internal */
export const readTrees = (
  root: string,
  paths: readonly string[],
): Effect.Effect<readonly TreeFile[], ToolError> =>
  pipe(
    callTreelint(paths.length, (native) => native.readTrees(root, paths)),
    Effect.map(Arr.map(treeFileOf)),
  );

/** @hime5 vpa-treelint.read-trees.during-rules */
export interface DuringRules {
  readonly placeFixes: (given: WrittenFixes) => readonly Fix[];
  readonly readMore: (paths: readonly string[]) => readonly TreeFile[];
}

/** @internal */
export const duringRules = (root: string): Effect.Effect<DuringRules, ToolError> =>
  pipe(
    addon,
    Effect.map(({ placeFixes, readTrees: read }) => ({
      placeFixes,
      readMore: (paths) => pipe(read(root, paths), Arr.map(treeFileOf)),
    })),
  );
