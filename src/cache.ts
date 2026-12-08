import { cacheRootEffect } from "@r_masseater/node-repo/cache";
import { Effect } from "effect";

import { configMissing } from "./errors.ts";
import type { VpToolsError } from "./errors.ts";

/**
 * Locates a folder under the user cache where vpa keeps downloaded data between runs, failing when
 * no cache home can be found.
 * @internal
 */
export const vpaCacheDirectory = (subdirectory: string): Effect.Effect<string, VpToolsError> =>
  cacheRootEffect(["vpa", subdirectory]).pipe(
    Effect.mapError(() => configMissing("No cache directory: set XDG_CACHE_HOME or HOME")),
  );
