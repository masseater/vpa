import { fileURLToPath } from "node:url";

import { checksFailed, toolFailed } from "@r_masseater/vpa";
import { Effect, FileSystem, Path } from "effect";

import { buildCrate } from "#/cargo.ts";
import type { ToolError, ToolServices } from "#/tool-types.ts";
import manifest from "#package.json" with { type: "json" };

import { prebuiltOf } from "./prebuilt.ts";
import { sharesReleaseLine } from "./release-line.ts";

/** @hime5 vpa-lintframe.addon.open.opened */
const opened = new Map<string, unknown>();

/** @hime5 vpa-lintframe.addon.open.holder */
interface Holder {
  exports: unknown;
}

const dlopen = (file: string): Effect.Effect<unknown, ToolError> =>
  Effect.try({
    try: () =>
      opened.getOrInsertComputed(file, () => {
        const holder: Holder = { exports: {} };
        process.dlopen(holder, file);
        return holder.exports;
      }),
    catch: toolFailed(file),
  });

const builtFrom = Effect.fn(function* builtFrom(
  crate: string,
): Effect.fn.Return<string, ToolError, ToolServices> {
  const fs = yield* FileSystem.FileSystem;
  const real = yield* fs.realPath(crate).pipe(Effect.mapError(toolFailed(crate)));
  return yield* buildCrate({ manifest: real, release: false });
});

const existing = (file: string): Effect.Effect<boolean, ToolError, FileSystem.FileSystem> =>
  FileSystem.FileSystem.use((fs) => fs.exists(file)).pipe(Effect.mapError(toolFailed(file)));

/** @internal */
export const addonFileFor: (url: string) => Effect.Effect<string, ToolError, ToolServices> =
  Effect.fn(function* addonFileFor(url: string): Effect.fn.Return<string, ToolError, ToolServices> {
    const path = yield* Path.Path;
    const module = fileURLToPath(url);
    const crate = path.join(path.dirname(module), "Cargo.toml");
    if (yield* existing(crate)) {
      return yield* builtFrom(crate);
    }
    return yield* prebuiltOf(module);
  });

interface AddonKind<Addon> {
  readonly isAddon: (value: unknown) => value is Addon;
  readonly madeBy: string;
}

/** @internal */
export const openAddon =
  <Addon>({ isAddon, madeBy }: AddonKind<Addon>) =>
  (file: string): Effect.Effect<Addon, ToolError> =>
    dlopen(file).pipe(
      Effect.filterOrFail(isAddon, () =>
        checksFailed(`${file} は vpa-lintframe の ${madeBy} で作ったアドオンではない`),
      ),
    );

/** @internal */
export const refuseOtherLine = (file: string, version: string): Effect.Effect<void, ToolError> => {
  if (sharesReleaseLine(manifest.version)(version)) {
    return Effect.void;
  }
  return Effect.fail(
    checksFailed(
      `${file} は vpa-lintframe ${version} で作ってあり、${manifest.version} と合わない。作り直す`,
    ),
  );
};
