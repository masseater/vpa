import type { mergeOutcomes, defineTool, installAll, listGitEntries } from "@r_masseater/vpa";
import { Array as Arr, Effect } from "effect";

import { grouped } from "./group.ts";
import type { LintGroup, Planned } from "./group.ts";
import type { NativeRule } from "./native-rule.ts";
import type { Prepared } from "./prepare.ts";
import type { Scope } from "./settings.ts";

type Finding = ReturnType<typeof mergeOutcomes>["findings"][number];

type ToolContext<Given> = Parameters<
  NonNullable<Parameters<typeof defineTool<string, Given, unknown>>[0]["check"]>
>[0];

type ToolError = Effect.Error<typeof installAll>;

type ToolServices = Effect.Services<
  ReturnType<NonNullable<Parameters<typeof defineTool>[0]["check"]>>
>;

/** @internal */
export type Listing = ReturnType<typeof listGitEntries>;

/** @internal */
export type LintOf<Rule, Own> = (call: {
  readonly root: string;
  readonly groups: readonly LintGroup<Rule>[];
  readonly settings: Own;
  readonly listing: Listing;
}) => Effect.Effect<readonly Finding[], ToolError, ToolServices>;

/** @internal */
export interface FileCheck<Rule, Own> {
  readonly files: readonly string[];
  readonly scope: Scope;
  readonly lint: LintOf<Rule | NativeRule, Own>;
  readonly context: Omit<ToolContext<unknown>, "settings">;
  readonly prepared: Prepared<Rule, Own>;
}

/** @internal */
export interface ListedCheck<Rule, Own> extends FileCheck<Rule, Own> {
  readonly listing: Listing;
}

/** @internal */
export const lintIn =
  <Rule, Own>({ context, lint, listing, prepared }: ListedCheck<Rule, Own>) =>
  (
    planned: readonly Planned<Rule | NativeRule>[],
  ): Effect.Effect<readonly Finding[], ToolError, ToolServices> =>
    Arr.match(grouped(planned), {
      onEmpty: () => Effect.succeed<readonly Finding[]>([]),
      onNonEmpty: (groups) =>
        lint({ root: context.root, groups, settings: prepared.folded.own, listing }),
    });
