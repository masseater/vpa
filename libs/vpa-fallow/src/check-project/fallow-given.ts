import { givenFiles, listGitFiles } from "@r_masseater/vpa";
import type { defineTool } from "@r_masseater/vpa";
import { Array as Arr, Effect, HashSet, Option, pipe } from "effect";

import type { Launch } from "#/fallow-launch.ts";
import type { Read } from "#/read-report/index.ts";
import type { Settings } from "#/settings.ts";
import type { Finding, ToolError, ToolServices } from "#/tool-types.ts";

import { analyzedFiles } from "./fallow-files.ts";

/**
 * @internal
 */
export type ToolContext = Parameters<
  NonNullable<Parameters<typeof defineTool<string, Settings, unknown>>[0]["check"]>
>[0];

/** @hime5 vpa-fallow.fallow-given.given */
export interface Given {
  readonly files: HashSet.HashSet<string>;
  readonly count: number;
}

/** @hime5 vpa-fallow.fallow-given.root */
const ROOT = ".";

/** @internal */
export const givenIn = (
  context: ToolContext,
  launch: Launch,
): Effect.Effect<Option.Option<Given>, ToolError, ToolServices> =>
  Arr.match(context.arguments, {
    onEmpty: () => Effect.succeedNone,
    onNonEmpty: Effect.fn(function* onNonEmpty() {
      const [analyzed, listed] = yield* Effect.all(
        [analyzedFiles(launch), listGitFiles(context.root, [])],
        { concurrency: "unbounded" },
      );
      const targets = HashSet.fromIterable(analyzed);
      const isTarget = (file: string): boolean => HashSet.has(targets, file);
      const files = yield* givenFiles({ context, listed, isTarget });
      const count = pipe(files, Arr.filter(isTarget), Arr.length);
      return { files: HashSet.fromIterable([ROOT, ...files]), count };
    }, Effect.asSome),
  });

/** @internal */
export const isAsked =
  (given: Option.Option<Given>) =>
  ({ file }: Finding): boolean =>
    Option.match(given, { onNone: () => true, onSome: ({ files }) => HashSet.has(files, file) });

/** @internal */
export const isAskedAmong =
  (given: Option.Option<Given>, involved: Read["involved"]) =>
  (finding: Finding): boolean => {
    const files = involved.get(finding) ?? [];
    return pipe(
      [finding.file, ...files],
      Arr.some((file) => isAsked(given)({ ...finding, file })),
    );
  };
