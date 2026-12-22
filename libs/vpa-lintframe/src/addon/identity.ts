import { toolFailed } from "@r_masseater/vpa";
import type { installAll } from "@r_masseater/vpa";
import { Array as Arr, Effect, FileSystem, Record as Rec, pipe } from "effect";

import { sha256 } from "#/digest.ts";

import { isNativeRule } from "./native.ts";

type ToolError = Effect.Error<typeof installAll>;

/** @hime5 vpa-lintframe.addon.identity.plugin-rules */
export type PluginRules = Readonly<
  Record<string, { readonly rules: Readonly<Record<string, unknown>> }>
>;

const addonFiles = (plugins: PluginRules): readonly string[] =>
  pipe(
    Rec.values(plugins),
    Arr.flatMap((plugin) => Rec.values(plugin.rules)),
    Arr.filter(isNativeRule),
    Arr.map((rule) => rule.native.file),
    Arr.dedupe,
  );

/** @internal */
export const addonIdentities = (
  plugins: PluginRules,
): Effect.Effect<readonly string[], ToolError, FileSystem.FileSystem> =>
  Effect.gen(function* identities() {
    const fs = yield* FileSystem.FileSystem;
    return yield* Effect.forEach(
      addonFiles(plugins),
      (file) =>
        fs.readFile(file).pipe(
          Effect.mapError(toolFailed(file)),
          Effect.flatMap((bytes) => sha256(Uint8Array.from(bytes))),
        ),
      { concurrency: "unbounded" },
    );
  });
