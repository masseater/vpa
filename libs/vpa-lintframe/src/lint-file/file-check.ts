import type { defineTool } from "@r_masseater/vpa";
import { Array as Arr, Effect, pipe } from "effect";

import type { NativeRule } from "#/addon/index.ts";
import type { AllFiles } from "#/all-files.ts";
import type { Prepared } from "#/resolve-rules/index.ts";
import { filesIn, grouped } from "#/select-targets/index.ts";
import type { Planned } from "#/select-targets/index.ts";
import type { Scope } from "#/settings/index.ts";
import type { Finding, ToolError, ToolServices } from "#/tool-types.ts";

import type { Lint } from "./lint-call.ts";
import { readsIn } from "./reads.ts";
import type { Reads } from "./reads.ts";

type ToolContext<Given> = Parameters<
  NonNullable<Parameters<typeof defineTool<string, Given, unknown>>[0]["check"]>
>[0];

/** @internal */
export interface FileCheck<Rule, Own> {
  readonly files: readonly string[];
  readonly scope: Scope;
  readonly lint: Lint<Rule, Own>;
  readonly context: Omit<ToolContext<unknown>, "settings">;
  readonly prepared: Prepared<Rule, Own>;
  readonly all: AllFiles;
}

/** @internal */
export interface ListedCheck<Rule, Own> extends FileCheck<Rule, Own> {
  readonly isAsked: (file: string) => boolean;
}

/**
 * @hime5 vpa-lintframe.file-check.found
 * @internal
 */
export interface Found {
  readonly findings: readonly Finding[];
  readonly reads: Reads;
}

/** @hime5 vpa-lintframe.file-check.nothing */
const NOTHING: Found = { findings: [], reads: new Map() };

/** @internal */
export const lintIn =
  <Rule, Own>({ context: { root }, lint, all, isAsked, prepared }: ListedCheck<Rule, Own>) =>
  (planned: readonly Planned<Rule | NativeRule>[]): Effect.Effect<Found, ToolError, ToolServices> =>
    Arr.match(grouped(planned), {
      onEmpty: () => Effect.succeed(NOTHING),
      onNonEmpty: (groups) =>
        Effect.gen(function* linting() {
          const files = filesIn(groups);
          const asked = pipe(files, Arr.filter(isAsked));
          const { own: settings } = prepared;
          const linted = yield* lint({ root, groups, asked, settings, listing: all.listing });
          const reads = yield* readsIn({ root, files, linted });
          return { findings: linted.findings, reads };
        }),
    });
