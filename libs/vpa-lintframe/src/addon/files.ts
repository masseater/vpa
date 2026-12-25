import { Array as Arr, Record as Rec, pipe } from "effect";

import { isNativeRule } from "./native.ts";

/** @hime5 vpa-lintframe.addon.files.plugin-rules */
export type PluginRules = Readonly<
  Record<string, { readonly rules: Readonly<Record<string, unknown>> }>
>;

/** @internal */
export const addonFiles = (plugins: PluginRules): readonly string[] =>
  pipe(
    Rec.values(plugins),
    Arr.flatMap((plugin) => Rec.values(plugin.rules)),
    Arr.filter(isNativeRule),
    Arr.map((rule) => rule.native.file),
    Arr.dedupe,
  );
