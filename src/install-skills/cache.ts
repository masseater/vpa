import { Context, Effect, Option } from "effect";
import type { Path } from "effect";

import { vpaCacheDirectory } from "#/cache.ts";
import type { VpToolsError } from "#/errors.ts";

/**
 * Overrides where downloaded skill repositories are cached, so tests and callers can point the
 * cache at a folder of their own.
 */
export const SkillCacheDirectory = Context.Reference<Option.Option<string>>(
  "vite-plus-adopt/SkillCacheDirectory",
  { defaultValue: Option.none },
);

/**
 * Folder that downloaded skill sources are kept in: the configured override if one is set,
 * otherwise the skills folder under the tool's cache.
 * @internal
 * @hime5 vite-plus-adopt.install-skills.skill-cache-directory
 */
export const skillCacheDirectory: Effect.Effect<string, VpToolsError, Path.Path> = Effect.gen(
  function* skillCache() {
    const configured = yield* SkillCacheDirectory;
    if (Option.isSome(configured)) {
      return configured.value;
    }
    return yield* vpaCacheDirectory("skills");
  },
);
