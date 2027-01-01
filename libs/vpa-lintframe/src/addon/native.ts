import { fileURLToPath } from "node:url";

import { checksFailed, toolFailed } from "@r_masseater/vpa";
import {
  Array as Arr,
  Effect,
  FileSystem,
  Option,
  Path,
  Predicate,
  Record as Rec,
  Schema,
  pipe,
} from "effect";

import { buildCrate } from "#/cargo.ts";
import type { ToolError, ToolServices } from "#/tool-types.ts";
import manifest from "#package.json" with { type: "json" };

import { exposes } from "./guard.ts";
import { prebuiltOf } from "./prebuilt.ts";
import { sharesReleaseLine } from "./release-line.ts";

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
  readonly meta: { readonly description: string; readonly readsOtherFiles: boolean };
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
  options: Schema.Array(Schema.String),
});

/** @hime5 vpa-lintframe.addon.native.described */
const DescribedSchema = DescribedRuleSchema.pipe(Schema.Array, Schema.fromJsonString);

/** @hime5 vpa-lintframe.addon.native.is-native-addon */
const isNativeAddon = exposes<NativeAddon>(["vpaLintframeVersion", "rules", "misfits", "check"]);

/** @hime5 vpa-lintframe.addon.native.loaded */
const loaded = new Map<string, NativeAddon>();

/** @hime5 vpa-lintframe.addon.native.holder */
interface Holder {
  exports: unknown;
}

const opened = (file: string): unknown => {
  const holder: Holder = { exports: {} };
  process.dlopen(holder, file);
  return holder.exports;
};

const dlopen = (file: string): Effect.Effect<NativeAddon, ToolError> =>
  Option.match(Option.fromUndefinedOr(loaded.get(file)), {
    onSome: Effect.succeed,
    onNone: () =>
      Effect.try({ try: () => opened(file), catch: toolFailed(file) }).pipe(
        Effect.filterOrFail(isNativeAddon, () =>
          checksFailed(`${file} は vpa-lintframe の plugin! で作ったアドオンではない`),
        ),
        Effect.tap((addon) => Effect.sync(() => loaded.set(file, addon))),
      ),
  });

const refuseOtherLine =
  (file: string) =>
  (addon: NativeAddon): Effect.Effect<NativeAddon, ToolError> =>
    Effect.succeed(addon).pipe(
      Effect.filterOrFail(
        (found) => sharesReleaseLine(manifest.version)(found.vpaLintframeVersion()),
        (found) =>
          checksFailed(
            `${file} は vpa-lintframe ${found.vpaLintframeVersion()} で作ってあり、${manifest.version} と合わない。作り直す`,
          ),
      ),
    );

const builtFrom = (crate: string): Effect.Effect<string, ToolError, ToolServices> =>
  Effect.gen(function* built() {
    const fs = yield* FileSystem.FileSystem;
    const real = yield* fs.realPath(crate).pipe(Effect.mapError(toolFailed(crate)));
    return yield* buildCrate({ manifest: real, release: false });
  });

const existing = (file: string): Effect.Effect<boolean, ToolError, FileSystem.FileSystem> =>
  FileSystem.FileSystem.use((fs) => fs.exists(file)).pipe(Effect.mapError(toolFailed(file)));

const addonFileFor = (url: string): Effect.Effect<string, ToolError, ToolServices> =>
  Effect.gen(function* addonFile() {
    const path = yield* Path.Path;
    const module = fileURLToPath(url);
    const directory = path.dirname(module);
    const crate = path.join(directory, "Cargo.toml");
    if (yield* existing(crate)) {
      return yield* builtFrom(crate);
    }
    return yield* prebuiltOf(module);
  });

const ruleOf =
  (addon: NativeAddon, file: string) =>
  ({
    name,
    description,
    readsOtherFiles,
    options: takes,
  }: typeof DescribedRuleSchema.Type): readonly [string, NativeRule] => [
    name,
    { meta: { description, readsOtherFiles }, native: { addon, name, file, takes } },
  ];

const namedTwice = (rules: readonly (typeof DescribedRuleSchema.Type)[]): readonly string[] =>
  pipe(
    Arr.groupBy(rules, (rule) => rule.name),
    Rec.filter((named) => Arr.isArrayNonEmpty(Arr.tailNonEmpty(named))),
    Rec.keys,
  );

/** @internal */
export const loadNativePlugin = (
  url: string,
): Effect.Effect<
  { readonly rules: Readonly<Record<string, NativeRule>> },
  ToolError,
  ToolServices
> =>
  Effect.gen(function* load() {
    const file = yield* addonFileFor(url);
    const addon = yield* dlopen(file).pipe(Effect.flatMap(refuseOtherLine(file)));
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
export const isNativeRule = (rule: unknown): rule is NativeRule =>
  Predicate.hasProperty(rule, "native") && Predicate.isObject(rule.native);
