import type { mergeOutcomes, defineTool, installAll } from "@r_masseater/vpa";
import type { Effect } from "effect";

import type { LintGroup } from "./group.ts";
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
export type LintOf<Rule, Own> = (call: {
  readonly root: string;
  readonly groups: readonly LintGroup<Rule>[];
  readonly settings: Own;
}) => Effect.Effect<readonly Finding[], ToolError, ToolServices>;

/** @internal */
export interface FileCheck<Rule, Own> {
  readonly files: readonly string[];
  readonly scope: Scope;
  readonly lint: LintOf<Rule | NativeRule, Own>;
  readonly context: Omit<ToolContext<unknown>, "settings">;
  readonly prepared: Prepared<Rule, Own>;
}
