import type { defineTool, installAll, listGitEntries, mergeOutcomes } from "@r_masseater/vpa";
import type { Effect } from "effect";

import type { NativeRule } from "#/resolve-rules/index.ts";
import type { LintGroup } from "#/select-targets/index.ts";

type Finding = ReturnType<typeof mergeOutcomes>["findings"][number];

type ToolError = Effect.Error<typeof installAll>;

type ToolServices = Effect.Services<
  ReturnType<NonNullable<Parameters<typeof defineTool>[0]["check"]>>
>;

/** @stability experimental */
export interface LintCall<Rule, Own> {
  readonly root: string;
  readonly groups: readonly LintGroup<Rule>[];
  readonly asked: readonly string[];
  readonly settings: Own;
  readonly listing: ReturnType<typeof listGitEntries>;
}

/**
 * @hime5 vpa-lintframe.lint-call.linted
 * @stability experimental
 */
export interface Linted {
  readonly findings: readonly Finding[];
  readonly reads?: Readonly<Record<string, readonly string[]>>;
}

/** @stability experimental */
export type Lint<Rule, Own> = (
  call: LintCall<Rule | NativeRule, Own>,
) => Effect.Effect<Linted, ToolError, ToolServices>;
