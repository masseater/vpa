import type { defineTool, installAll } from "@r_masseater/vpa";
import { Array as Arr, Effect } from "effect";

import { activeRules, enabledIds } from "./active.ts";
import type { ActiveRule } from "./active.ts";
import { allFilesIn } from "./all-files.ts";
import { filesIn, grouped } from "./group.ts";
import type { LintCall } from "./lint-call.ts";
import type { NativeRule } from "./native-rule.ts";
import { preparedOf } from "./prepare.ts";
import type { PrepareRequest } from "./prepare.ts";
import type { LintSettings, RuleMeta } from "./settings.ts";
import { plannedAmong } from "./targets.ts";

type ToolError = Effect.Error<typeof installAll>;

type ToolServices = Effect.Services<
  ReturnType<NonNullable<Parameters<typeof defineTool>[0]["check"]>>
>;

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
export const resolveBy =
  <Rule extends RuleMeta, Own>(linter: PrepareRequest<Rule, Own>["linter"]) =>
  ({
    root,
    settings,
    file,
  }: ResolveRequest<LintSettings<Rule, Own>>): Effect.Effect<
    readonly ActiveRule<Rule | NativeRule>[],
    ToolError,
    ToolServices
  > =>
    Effect.gen(function* resolved() {
      const { files } = yield* allFilesIn(root);
      const prepared = yield* preparedOf({ linter, settings, files });
      return activeRules(prepared)(file).rules;
    });

/** @internal */
export const planBy =
  <Rule extends RuleMeta, Own>(linter: PrepareRequest<Rule, Own>["linter"]) =>
  ({
    root,
    settings,
    files,
  }: PlanRequest<LintSettings<Rule, Own>>): Effect.Effect<
    Plan<Rule | NativeRule, Own>,
    ToolError,
    ToolServices
  > =>
    Effect.gen(function* planned() {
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
