import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

import { packageJsonAbove } from "@r_masseater/node-repo/kestrion/node";
import { checksFailed, toolFailed } from "@r_masseater/vpa";
import type { installAll, defineTool } from "@r_masseater/vpa";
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

import manifest from "#package.json" with { type: "json" };

import { buildCrate } from "./cargo.ts";
import { exposes } from "./guard.ts";
import { addonFileOf, platformTarget } from "./target.ts";

type ToolError = Effect.Error<typeof installAll>;

type ToolServices = Effect.Services<
  ReturnType<NonNullable<Parameters<typeof defineTool>[0]["check"]>>
>;

/**
 * @hime5 vpa-lintframe.addon.native.native-addon
 * @stability experimental
 */
export interface NativeAddon {
  readonly vpaLintframeVersion: () => string;
  readonly rules: () => string;
  readonly check: (name: string, input: Uint8Array, options: string) => string;
}

/**
 * @hime5 vpa-lintframe.addon.native.native-rule
 * @stability experimental
 */
export interface NativeRule {
  readonly meta: { readonly description: string; readonly readsOtherFiles: boolean };
  readonly native: { readonly addon: NativeAddon; readonly name: string; readonly file: string };
}

/** @hime5 vpa-lintframe.addon.native.described-rule */
const DescribedRuleSchema = Schema.Struct({
  name: Schema.String,
  description: Schema.String,
  readsOtherFiles: Schema.Boolean,
});

/** @hime5 vpa-lintframe.addon.native.package-name */
const PackageNameSchema = Schema.fromJsonString(Schema.Struct({ name: Schema.String }));

/** @hime5 vpa-lintframe.addon.native.described */
const DescribedSchema = DescribedRuleSchema.pipe(Schema.Array, Schema.fromJsonString);

/** @hime5 vpa-lintframe.addon.native.is-native-addon */
const isNativeAddon = exposes<NativeAddon>(["vpaLintframeVersion", "rules", "check"]);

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

const refuseOtherVersion =
  (file: string) =>
  (addon: NativeAddon): Effect.Effect<NativeAddon, ToolError> =>
    Effect.succeed(addon).pipe(
      Effect.filterOrFail(
        (found) => found.vpaLintframeVersion() === manifest.version,
        (found) =>
          checksFailed(
            `${file} は vpa-lintframe ${found.vpaLintframeVersion()} で作ってあり、${manifest.version} と合わない。作り直す`,
          ),
      ),
    );

const platformPackageOf = (
  module: string,
  manifestFile: string,
): Effect.Effect<string, ToolError, FileSystem.FileSystem> =>
  Effect.gen(function* platformPackage() {
    const fs = yield* FileSystem.FileSystem;
    const { name } = yield* fs
      .readFileString(manifestFile)
      .pipe(
        Effect.flatMap(Schema.decodeEffect(PackageNameSchema)),
        Effect.mapError(toolFailed(manifestFile)),
      );
    const specifier = `${name}-${platformTarget()}`;
    return yield* Effect.try({
      try: () => createRequire(module).resolve(specifier),
      catch: toolFailed(specifier),
    });
  });

const prebuiltOf = (
  module: string,
): Effect.Effect<string, ToolError, FileSystem.FileSystem | Path.Path> =>
  Effect.gen(function* prebuilt() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const found = yield* Effect.fromOption(packageJsonAbove(path.dirname(module))).pipe(
      Effect.mapError(() => checksFailed(`${module} の上に package.json が無い`)),
    );
    const packageDir = path.dirname(found);
    const inPackage = path.join(packageDir, "native", addonFileOf(path.basename(packageDir)));
    const bundled = yield* fs.exists(inPackage).pipe(Effect.mapError(toolFailed(inPackage)));
    if (bundled) {
      return inPackage;
    }
    return yield* platformPackageOf(module, found);
  });

const builtFrom = (crate: string): Effect.Effect<string, ToolError, ToolServices> =>
  Effect.gen(function* built() {
    const fs = yield* FileSystem.FileSystem;
    const real = yield* fs.realPath(crate).pipe(Effect.mapError(toolFailed(crate)));
    return yield* buildCrate({ manifest: real, release: false });
  });

const addonFileFor = (url: string): Effect.Effect<string, ToolError, ToolServices> =>
  Effect.gen(function* addonFile() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const module = fileURLToPath(url);
    const crate = path.join(path.dirname(module), "Cargo.toml");
    const hasCrate = yield* fs.exists(crate).pipe(Effect.mapError(toolFailed(crate)));
    if (hasCrate) {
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
  }: typeof DescribedRuleSchema.Type): readonly [string, NativeRule] => [
    name,
    { meta: { description, readsOtherFiles }, native: { addon, name, file } },
  ];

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
    const addon = yield* dlopen(file).pipe(Effect.flatMap(refuseOtherVersion(file)));
    const described = yield* Schema.decodeEffect(DescribedSchema)(addon.rules()).pipe(
      Effect.mapError(toolFailed(file)),
    );
    const rules = pipe(described, Arr.map(ruleOf(addon, file)));
    return { rules: Rec.fromEntries(rules) };
  });

/** @stability experimental */
export const isNativeRule = (rule: unknown): rule is NativeRule =>
  Predicate.hasProperty(rule, "native") && Predicate.isObject(rule.native);
