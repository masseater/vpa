import type { listGitEntries } from "@r_masseater/vpa";
import type { Effect } from "effect";

import type { NativeRule } from "#/addon/index.ts";
import type { LintGroup } from "#/select-targets/index.ts";
import type { Finding, ToolError, ToolServices } from "#/tool-types.ts";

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
