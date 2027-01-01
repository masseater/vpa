import { toolFailed } from "@r_masseater/vpa";
import { Array as Arr, Effect, Option, pipe } from "effect";

import { withSpans } from "#/addon/index.ts";
import { languageKey, loadLanguage, readsPath } from "#/languages/index.ts";
import type { Fix, KindTable, Problem, ReadOutput, TreeLanguage } from "#/languages/index.ts";
import type { ToolError, ToolServices } from "#/tool-types.ts";

import { documentOf } from "./document.ts";
import type { Document } from "./document.ts";
import { treeView } from "./view.ts";

/** @hime5 vpa-lintframe.tree.reader.tree-file */
export interface TreeFile {
  readonly path: string;
  readonly written: string;
  readonly problem: Option.Option<Problem>;
  readonly document: Option.Option<Document<KindTable>>;
}

/**
 * @hime5 vpa-lintframe.tree.reader.reader
 * @internal
 */
export interface Reader {
  readonly key: string;
  readonly read: (paths: readonly string[]) => readonly TreeFile[];
  readonly readAll: (paths: readonly string[]) => Effect.Effect<readonly TreeFile[], ToolError>;
  readonly placeFixes: (written: string, fixes: readonly Fix[]) => readonly Fix[];
}

/** @internal */
export const readerOf =
  (root: string) =>
  (language: TreeLanguage): Effect.Effect<Reader, ToolError, ToolServices> =>
    Effect.map(loadLanguage(language), ({ name, file, addon, shapes }) => {
      const key = languageKey(language);
      const isRead = readsPath(language.extensions);
      const treeFileOf = ({ path, text = "", tree, problem }: ReadOutput): TreeFile => ({
        path,
        written: text,
        problem: Option.fromNullishOr(problem),
        document: pipe(
          Option.fromNullishOr(tree),
          Option.map((bytes) => documentOf({ key, view: treeView(bytes), shapes })),
        ),
      });
      const read = (paths: readonly string[]): readonly TreeFile[] => {
        const own = pipe(paths, Arr.filter(isRead));
        return pipe(addon.readTrees(root, name, own), Arr.map(treeFileOf));
      };
      return {
        key,
        read,
        readAll: (paths) =>
          Effect.try({ try: () => read(paths), catch: toolFailed(file) }).pipe(
            withSpans(addon),
            Effect.withSpan("vpa-lintframe.read_language", {
              attributes: { "vpa-lintframe.language": name, "vpa-lintframe.files": paths.length },
            }),
          ),
        placeFixes: addon.placeFixes,
      };
    });
