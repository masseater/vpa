import type { Finding, ToolContext, ToolError, ToolServices } from "@r_masseater/vpa";
import type { Effect } from "effect";

import type { NativeRule } from "./addon/index.ts";
import type { LintGroup } from "./group.ts";
import type { Prepared } from "./prepare.ts";
import type { Scope } from "./settings.ts";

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
