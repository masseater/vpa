import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

import { packageJsonAbove } from "@r_masseater/pnpm-files/node";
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

import { BLOOD_MANIFEST, buildPackage } from "#/blood.ts";
import { buildCrate } from "#/cargo.ts";
import manifest from "#package.json" with { type: "json" };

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
  readonly check: (input: Uint8Array, rules: string) => string;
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

/** @hime5 vpa-lintframe.addon.native.blood-protocol */
const BLOOD_PROTOCOL = "blood-2";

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
        (found) => Arr.contains([manifest.version, BLOOD_PROTOCOL], found.vpaLintframeVersion()),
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

const bloodBuiltFrom = (directory: string): Effect.Effect<string, ToolError, ToolServices> =>
  Effect.gen(function* built() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const real = yield* fs.realPath(directory).pipe(Effect.mapError(toolFailed(directory)));
    const found = yield* Effect.fromOption(packageJsonAbove(real)).pipe(
      Effect.mapError(() => checksFailed(`${real} の上に package.json が無い`)),
    );
    const cache = path.join(path.dirname(found), "node_modules", ".cache", "vpa-lintframe");
    yield* fs.makeDirectory(cache, { recursive: true }).pipe(Effect.mapError(toolFailed(cache)));
    const output = path.join(cache, addonFileOf(path.basename(real)));
    return yield* buildPackage({ directory: real, output });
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
    if (yield* existing(path.join(directory, BLOOD_MANIFEST))) {
      return yield* bloodBuiltFrom(directory);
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
    const addon = yield* dlopen(file).pipe(Effect.flatMap(refuseOtherVersion(file)));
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
