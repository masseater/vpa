import { checksFailed, toolFailed } from "@r_masseater/vpa";
import { Array as Arr, Effect, Predicate, Record as Rec, Schema, pipe } from "effect";

import type { ToolError, ToolServices } from "#/tool-types.ts";

import { exposes } from "./guard.ts";
import { addonFileFor, openAddon, refuseOtherLine } from "./open.ts";

/**
 * @hime5 vpa-lintframe.addon.native.native-addon
 * @stability experimental
 */
export interface NativeAddon {
  readonly vpaLintframeVersion: () => string;
  readonly rules: () => string;
  readonly misfits: (rule: string, options: string) => string;
  readonly check: (input: Uint8Array, rules: string) => string;
}

/**
 * @hime5 vpa-lintframe.addon.native.native-rule
 * @stability experimental
 */
export interface NativeRule {
  readonly meta: {
    readonly description: string;
    readonly readsOtherFiles: boolean;
    readonly extensions?: readonly string[];
  };
  readonly native: {
    readonly addon: NativeAddon;
    readonly name: string;
    readonly file: string;
    readonly takes: readonly string[];
  };
}

/** @hime5 vpa-lintframe.addon.native.described-rule */
const DescribedRuleSchema = Schema.Struct({
  name: Schema.String,
  description: Schema.String,
  readsOtherFiles: Schema.Boolean,
  extensions: Schema.String.pipe(Schema.Array, Schema.optionalKey),
  options: Schema.Array(Schema.String),
});

/** @hime5 vpa-lintframe.addon.native.described */
const DescribedSchema = DescribedRuleSchema.pipe(Schema.Array, Schema.fromJsonString);

const openPlugin = openAddon({
  isAddon: exposes<NativeAddon>(["vpaLintframeVersion", "rules", "misfits", "check"]),
  madeBy: "plugin!",
});

const ruleOf =
  (addon: NativeAddon, file: string) =>
  ({
    name,
    options: takes,
    ...meta
  }: typeof DescribedRuleSchema.Type): readonly [string, NativeRule] => [
    name,
    { meta, native: { addon, name, file, takes } },
  ];

const namedTwice = (rules: readonly (typeof DescribedRuleSchema.Type)[]): readonly string[] =>
  pipe(
    Arr.groupBy(rules, (rule) => rule.name),
    Rec.filter((named) => Arr.isArrayNonEmpty(Arr.tailNonEmpty(named))),
    Rec.keys,
  );

/** @internal */
export const loadNativePlugin: (
  url: string,
) => Effect.Effect<
  { readonly rules: Readonly<Record<string, NativeRule>> },
  ToolError,
  ToolServices
> = Effect.fn(function* loadNativePlugin(
  url: string,
): Effect.fn.Return<
  { readonly rules: Readonly<Record<string, NativeRule>> },
  ToolError,
  ToolServices
> {
  const file = yield* addonFileFor(url);
  const addon = yield* openPlugin(file);
  yield* refuseOtherLine(file, addon.vpaLintframeVersion());
  const described = yield* Schema.decodeEffect(DescribedSchema)(addon.rules()).pipe(
    Effect.mapError(toolFailed(file)),
    Effect.filterOrFail(
      (rules) => Arr.isReadonlyArrayEmpty(namedTwice(rules)),
      (rules) =>
        checksFailed(
          `${file} は同じ名前のルールを 2 つ以上持っている: ${Arr.join(namedTwice(rules), ", ")}`,
        ),
    ),
  );
  const rules = pipe(described, Arr.map(ruleOf(addon, file)));
  return { rules: Rec.fromEntries(rules) };
});

/** @stability experimental */
export const isNativeRule: Predicate.Refinement<unknown, NativeRule> = Predicate.compose(
  Predicate.hasProperty("native"),
  (rule): rule is NativeRule => Predicate.isObject(rule.native),
);
