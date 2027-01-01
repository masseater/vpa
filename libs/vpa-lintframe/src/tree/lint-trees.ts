import { Array as Arr, Effect, pipe } from "effect";

import { languageKey } from "#/languages/index.ts";
import type { Lint } from "#/lint-file/index.ts";
import type { ActiveRule } from "#/resolve-rules/index.ts";
import type { ToolError, ToolServices } from "#/tool-types.ts";

import { lintGroup, scriptsIn } from "./lint-group.ts";
import type { Call, LinterName } from "./lint-group.ts";
import { filesAmong } from "./other-files.ts";
import { readerOf } from "./reader.ts";
import type { TreeRule } from "./rule.ts";
import { readsOthers } from "./tree-rules.ts";

const listedFiles = (
  { listing }: Call,
  scripts: readonly ActiveRule<TreeRule>[],
): Effect.Effect<readonly string[], ToolError, ToolServices> => {
  if (!pipe(scripts, Arr.some(readsOthers))) {
    return Effect.succeed([]);
  }
  return pipe(
    listing,
    Effect.map((entries) =>
      pipe(
        entries,
        Arr.filter(({ kind }) => kind === "file"),
        Arr.map(({ path }) => path),
      ),
    ),
  );
};

/** @stability experimental */
export const lintTrees =
  ({ name }: LinterName): Lint<TreeRule, unknown> =>
  (call) =>
    Effect.gen(function* lintAll() {
      const { root, groups } = call;
      const scripts = pipe(groups, Arr.flatMap(scriptsIn));
      const languages = pipe(
        scripts,
        Arr.flatMap(({ rule }) => rule.languages),
        Arr.dedupeWith((one, other) => languageKey(one) === languageKey(other)),
      );
      const opened = yield* Effect.forEach(languages, readerOf(root), { concurrency: 1 });
      const listed = yield* listedFiles(call, scripts);
      const readers = new Map(
        pipe(
          opened,
          Arr.map((reader) => [reader.key, reader]),
        ),
      );
      const reading = { name, root, readers, others: filesAmong(listed) };
      const found = yield* Effect.forEach(groups, lintGroup(reading), { concurrency: 1 });
      return { findings: Arr.flatten(found) };
    });
