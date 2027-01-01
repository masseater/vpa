import type { defineTool, installAll } from "@r_masseater/vpa";
import type { Effect, Schema } from "effect";

import type { ActiveRule } from "./active.ts";
import type { Lint } from "./lint-call.ts";
import type { NativeRule } from "./native-rule.ts";
import type { Merge } from "./own.ts";
import { planBy, resolveBy } from "./plan.ts";
import type { Plan, PlanRequest, ResolveRequest } from "./plan.ts";
import { settingsSchemaOf } from "./settings-schema.ts";
import type { Fields, LintSettings, NativePlugin, Plugin, RuleMeta, Scope } from "./settings.ts";
import { checkBy, rulesBy } from "./tool-runs.ts";

type ToolError = Effect.Error<typeof installAll>;

type ToolRun<Given> = NonNullable<
  Parameters<typeof defineTool<string, Given, unknown>>[0]["check"]
>;

type ToolRules<Given> = NonNullable<
  Parameters<typeof defineTool<string, Given, unknown>>[0]["rules"]
>;

type ToolServices = Effect.Services<
  ReturnType<NonNullable<Parameters<typeof defineTool>[0]["check"]>>
>;

/** @stability experimental */
export interface LinterDefinition<Rule extends RuleMeta, Own extends Fields> {
  readonly files: readonly string[];
  readonly scope: Scope;
  readonly settings: Schema.Struct<Own>;
  readonly merge?: Merge<Schema.Struct.Type<Own>>;
  readonly lint: Lint<Rule, Schema.Struct.Type<Own>>;
}

/** @stability experimental */
export interface Linter<Rule extends RuleMeta, Own> {
  readonly settings: Schema.Codec<LintSettings<Rule, Own>, unknown>;
  readonly check: ToolRun<LintSettings<Rule, Own>>;
  readonly rules: ToolRules<LintSettings<Rule, Own>>;
  readonly defineRule: <Given extends Rule>(rule: Given) => Given;
  readonly definePlugin: (plugin: Plugin<Rule>) => Plugin<Rule>;
  readonly nativePlugin: (module: string) => NativePlugin;
  readonly resolve: (
    request: ResolveRequest<LintSettings<Rule, Own>>,
  ) => Effect.Effect<readonly ActiveRule<Rule | NativeRule>[], ToolError, ToolServices>;
  readonly plan: (
    request: PlanRequest<LintSettings<Rule, Own>>,
  ) => Effect.Effect<Plan<Rule | NativeRule, Own>, ToolError, ToolServices>;
}

/** @stability experimental */
export const defineLinter = <Rule extends RuleMeta, Own extends Fields>(
  definition: LinterDefinition<Rule, Own>,
): Linter<Rule, Schema.Struct.Type<Own>> => ({
  settings: settingsSchemaOf<Rule, Own>(definition.settings),
  check: checkBy(definition),
  rules: rulesBy(definition),
  defineRule: (rule) => rule,
  definePlugin: (plugin) => plugin,
  nativePlugin: (module) => ({ native: module }),
  resolve: resolveBy(definition),
  plan: planBy(definition),
});
