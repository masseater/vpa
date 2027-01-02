import { Array as Arr, Effect, Option, pipe } from "effect";

import { languageKey } from "#/languages/index.ts";
import type { ActiveRule } from "#/resolve-rules/index.ts";
import { runningRule } from "#/running-rule.ts";
import type { Finding, ToolError } from "#/tool-types.ts";

import { undeclaredRead } from "./other-files.ts";
import type { OtherFiles } from "./other-files.ts";
import type { Reader, TreeFile } from "./reader.ts";
import type { Run, TreeRule } from "./rule.ts";

/** @hime5 vpa-lintframe.tree.tree-rules.readers */
export type Readers = ReadonlyMap<string, Reader>;

/** @hime5 vpa-lintframe.tree.tree-rules.files-read */
export interface FilesRead {
  readonly reader: Reader;
  readonly files: readonly TreeFile[];
}

/** @hime5 vpa-lintframe.tree.tree-rules.running */
interface Running {
  readonly readers: Readers;
  readonly others: OtherFiles;
  readonly read: readonly FilesRead[];
}

/** @internal */
export const readsOthers = ({ rule }: ActiveRule<TreeRule>): boolean =>
  rule.meta.readsOtherFiles === true;

/** @internal */
export const readersFor =
  (readers: Readers) =>
  (rules: readonly ActiveRule<TreeRule>[]): readonly Reader[] =>
    pipe(
      rules,
      Arr.flatMap(({ rule }) => rule.languages),
      Arr.map(languageKey),
      Arr.dedupe,
      Arr.map((key) => Option.fromUndefinedOr(readers.get(key))),
      Arr.getSomes,
    );

const runsOf =
  ({ id }: ActiveRule<TreeRule>, filesIn: Run["filesIn"]) =>
  ({ files, reader: { placeFixes } }: FilesRead): readonly Run[] =>
    pipe(
      files,
      Arr.map((file) => ({ id, file, filesIn, placeFixes })),
    );

/** @internal */
export const treeFindings = ({
  readers,
  others,
  read,
}: Running): ((active: ActiveRule<TreeRule>) => Effect.Effect<readonly Finding[], ToolError>) =>
  Effect.fn(function* run(
    active: ActiveRule<TreeRule>,
  ): Effect.fn.Return<readonly Finding[], ToolError> {
    const { id, rule, options } = active;
    const own = readersFor(readers)([active]);
    const filesIn: Run["filesIn"] = (globs) => {
      if (readsOthers(active)) {
        return others(own)(globs);
      }
      throw undeclaredRead(id);
    };
    const look = yield* Effect.sync(() => rule.start(options)).pipe(runningRule({ id }));
    const runs = pipe(
      read,
      Arr.filter(({ reader }) => Arr.contains(own, reader)),
      Arr.flatMap(runsOf(active, filesIn)),
    );
    const found = yield* Effect.forEach(
      runs,
      (one) => Effect.sync(() => look(one)).pipe(runningRule({ id, file: one.file.path })),
      { concurrency: 1 },
    );
    return Arr.flatten(found);
  });
