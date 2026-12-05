import { cacheRootEffect } from "@r_masseater/masseater-utils/cache";
import { Effect } from "effect";

import { configMissing } from "./errors.ts";
import type { VpToolsError } from "./errors.ts";

/** @internal */
export const vpaCacheDirectory = (subdirectory: string): Effect.Effect<string, VpToolsError> =>
  cacheRootEffect(["vpa", subdirectory]).pipe(
    Effect.mapError(() => configMissing("No cache directory: set XDG_CACHE_HOME or HOME")),
  );
