import type { Preset, SelectionOf } from "#/define-preset.ts";

import { composeFrom } from "./compose/index.ts";
import type { Compose } from "./compose/index.ts";
import { BUILT_IN } from "./presets/index.ts";

type BuiltInPresets = typeof BUILT_IN;

declare module "vite" {
  interface PresetCatalog extends BuiltInPresets {}

  interface UserConfig {
    readonly presets?: SelectionOf<PresetCatalog>;
  }
}

/** @stability experimental */
export const composeWith = (
  own: Readonly<Record<string, Preset>> & { readonly [Name in keyof BuiltInPresets]?: never },
): Compose => composeFrom({ ...BUILT_IN, ...own });

export { bannedFiles } from "./banned-files.ts";
export { definePreset } from "./define-preset.ts";
