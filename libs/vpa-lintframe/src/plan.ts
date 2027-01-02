import { Array as Arr, Effect } from "effect";

import type { NativeRule } from "./addon/index.ts";
import { allFilesIn } from "./all-files.ts";
import type { LintCall } from "./lint-file/index.ts";
import { activeRules, enabledIds, preparedOf } from "./resolve-rules/index.ts";
import type { ActiveRule, PrepareRequest } from "./resolve-rules/index.ts";
import { filesIn, grouped, plannedAmong } from "./select-targets/index.ts";
import type { LintSettings, RuleMeta } from "./settings/index.ts";
import type { ToolError, ToolServices } from "./tool-types.ts";

/** @stability experimental */
export interface ResolveRequest<Settings> {
  readonly root: string;
  readonly settings: Settings;
  readonly file: string;
}

/** @stability experimental */
export interface PlanRequest<Settings> {
  readonly root: string;
  readonly settings: Settings;
  readonly files: readonly string[];
}

/** @stability experimental */
export interface Plan<Rule, Own> extends LintCall<Rule, Own> {
  readonly rules: number;
}

/** @internal */
export const resolveBy = <Rule extends RuleMeta, Own>(
  linter: PrepareRequest<Rule, Own>["linter"],
): ((
  request: ResolveRequest<LintSettings<Rule, Own>>,
) => Effect.Effect<readonly ActiveRule<Rule | NativeRule>[], ToolError, ToolServices>) =>
  Effect.fn(function* resolved({
    root,
    settings,
    file,
  }: ResolveRequest<LintSettings<Rule, Own>>): Effect.fn.Return<
    readonly ActiveRule<Rule | NativeRule>[],
    ToolError,
    ToolServices
  > {
    const { files } = yield* allFilesIn(root);
    const prepared = yield* preparedOf({ linter, settings, files });
    return activeRules(prepared)(file).rules;
  });

/** @internal */
export const planBy = <Rule extends RuleMeta, Own>(
  linter: PrepareRequest<Rule, Own>["linter"],
): ((
  request: PlanRequest<LintSettings<Rule, Own>>,
) => Effect.Effect<Plan<Rule | NativeRule, Own>, ToolError, ToolServices>) =>
  Effect.fn(function* planned({
    root,
    settings,
    files,
  }: PlanRequest<LintSettings<Rule, Own>>): Effect.fn.Return<
    Plan<Rule | NativeRule, Own>,
    ToolError,
    ToolServices
  > {
    const all = yield* allFilesIn(root);
    const prepared = yield* preparedOf({ linter, settings, files: all.files });
    const groups = grouped(plannedAmong({ files: linter.files, prepared })(files));
    return {
      root,
      groups,
      asked: filesIn(groups),
      settings: prepared.own,
      listing: all.listing,
      rules: Arr.length(enabledIds(prepared.folded)),
    };
  });
