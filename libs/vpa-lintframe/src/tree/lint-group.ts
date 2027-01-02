import { Array as Arr, Effect, Option, pipe } from "effect";

import { isNativeRule } from "#/addon/index.ts";
import type { NativeRule } from "#/addon/index.ts";
import type { LintCall } from "#/lint-file/index.ts";
import type { ActiveRule } from "#/resolve-rules/index.ts";
import type { Finding, ToolError, ToolServices } from "#/tool-types.ts";

import { nativeFindings } from "./native-rules.ts";
import type { OtherFiles } from "./other-files.ts";
import type { TreeFile } from "./reader.ts";
import type { TreeRule } from "./rule.ts";
import { readersFor, treeFindings } from "./tree-rules.ts";
import type { FilesRead, Readers } from "./tree-rules.ts";

/**
 * @internal
 * @hime5 vpa-lintframe.tree.lint-group.call
 */
export type Call = LintCall<NativeRule | TreeRule, unknown>;

type Group = Call["groups"][number];

type Active = Group["rules"][number];

/** @hime5 vpa-lintframe.tree.lint-group.linter-name */
export interface LinterName {
  readonly name: string;
}

/** @hime5 vpa-lintframe.tree.lint-group.reading */
export interface Reading extends LinterName {
  readonly root: string;
  readonly readers: Readers;
  readonly others: OtherFiles;
}

const isNative = (active: Active): active is ActiveRule<NativeRule> => isNativeRule(active.rule);

const isScript = (active: Active): active is ActiveRule<TreeRule> => !isNativeRule(active.rule);

/** @internal */
export const scriptsIn = ({ rules }: Group): readonly ActiveRule<TreeRule>[] =>
  pipe(rules, Arr.filter(isScript));

const syntaxFindings =
  (name: string) =>
  ({ path, problem }: TreeFile): readonly Finding[] =>
    pipe(
      problem,
      Option.map(({ line, column, message }) => ({
        file: path,
        line,
        column,
        rule: `${name}/syntax`,
        message,
      })),
      Option.toArray,
    );

/** @internal */
export const lintGroup = ({
  name,
  root,
  readers,
  others,
}: Reading): ((group: Group) => Effect.Effect<readonly Finding[], ToolError, ToolServices>) =>
  Effect.fn(function* lintGroupOf(
    group: Group,
  ): Effect.fn.Return<readonly Finding[], ToolError, ToolServices> {
    const scripts = scriptsIn(group);
    const read = yield* Effect.forEach(
      readersFor(readers)(scripts),
      (reader) =>
        Effect.map(reader.readAll(group.files), (files): FilesRead => ({ reader, files })),
      { concurrency: 1 },
    );
    const files = pipe(
      read,
      Arr.flatMap((one) => one.files),
    );
    const natives = pipe(group.rules, Arr.filter(isNative));
    const inRust = yield* nativeFindings({ root, paths: group.files, read: files })(natives);
    const inScript = yield* Effect.forEach(scripts, treeFindings({ readers, others, read }), {
      concurrency: 1,
    });
    return [...pipe(files, Arr.flatMap(syntaxFindings(name))), ...inRust, ...Arr.flatten(inScript)];
  });
