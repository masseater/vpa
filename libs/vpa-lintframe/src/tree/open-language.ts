import { toolFailed } from "@r_masseater/vpa";
import { Array as Arr, Effect, Option, pipe } from "effect";

import { withSpans } from "#/addon/index.ts";
import { languageKey, loadLanguage } from "#/languages/index.ts";
import type {
  Fix,
  KindTable,
  Problem,
  ReadOutput,
  TextFile,
  TreeLanguage,
} from "#/languages/index.ts";
import type { ToolError, ToolServices } from "#/tool-types.ts";

import { documentOf } from "./document.ts";
import type { Document } from "./document.ts";
import { readAs } from "./read-as.ts";
import { treeView } from "./view.ts";

/** @hime5 vpa-lintframe.tree.open-language.paths */
interface Paths {
  readonly root: string;
  readonly paths: readonly string[];
}

/** @hime5 vpa-lintframe.tree.open-language.read-text */
interface ReadText {
  readonly path: string;
  readonly text: Option.Option<string>;
  readonly problem: Option.Option<Problem>;
}

interface ReadTree<Table extends KindTable> extends ReadText {
  readonly document: () => Option.Option<Pick<Document<Table>, "source" | "walk">>;
}

interface OpenedLanguage<Table extends KindTable> {
  readonly findText: (root: string, path: string) => Option.Option<string>;
  readonly readTexts: (given: Paths) => Effect.Effect<readonly ReadText[], ToolError>;
  readonly readTrees: (given: Paths) => Effect.Effect<readonly ReadTree<Table>[], ToolError>;
  readonly parseTrees: (
    files: readonly TextFile[],
  ) => Effect.Effect<readonly ReadTree<Table>[], ToolError>;
  readonly placeFixes: (written: string, fixes: readonly Fix[]) => readonly Fix[];
}

const readTextOf = ({ path, text, problem }: ReadOutput): ReadText => ({
  path,
  text: Option.fromUndefinedOr(text),
  problem: Option.fromNullishOr(problem),
});

/** @stability experimental */
export const openLanguage = <Table extends KindTable>(
  language: TreeLanguage<Table>,
): Effect.Effect<OpenedLanguage<Table>, ToolError, ToolServices> =>
  Effect.map(loadLanguage(language), ({ name, file, addon, shapes }) => {
    const key = languageKey(language);
    const isRead = readAs([language]);
    const readTreeOf = (output: ReadOutput): ReadTree<Table> => ({
      ...readTextOf(output),
      document: () =>
        pipe(
          Option.fromNullishOr(output.tree),
          Option.map((bytes) => documentOf({ key, view: treeView(bytes), shapes })),
          Option.filter(isRead),
        ),
    });
    const calling = (
      files: number,
      call: () => readonly ReadOutput[],
    ): Effect.Effect<readonly ReadOutput[], ToolError> =>
      Effect.try({ try: call, catch: toolFailed(file) }).pipe(
        withSpans(addon),
        Effect.withSpan("vpa-lintframe.open_language", {
          attributes: { "vpa-lintframe.language": name, "vpa-lintframe.files": files },
        }),
      );
    return {
      findText: (root, path) => Option.fromNullishOr(addon.findText(root, path)),
      readTexts: ({ root, paths }) =>
        calling(paths.length, () => addon.readTexts(root, paths)).pipe(
          Effect.map(Arr.map(readTextOf)),
        ),
      readTrees: ({ root, paths }) =>
        calling(paths.length, () => addon.readTrees(root, name, paths)).pipe(
          Effect.map(Arr.map(readTreeOf)),
        ),
      parseTrees: (files) =>
        calling(files.length, () => addon.parseTrees(name, files)).pipe(
          Effect.map(Arr.map(readTreeOf)),
        ),
      placeFixes: addon.placeFixes,
    };
  });
