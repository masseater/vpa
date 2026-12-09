import { Context, Effect, Option } from "effect";
import type { Path } from "effect";

import { vpaCacheDirectory } from "#/cache.ts";
import type { VpToolsError } from "#/errors.ts";

/** @hime5 vite-plus-adopt.install-skills.skill-cache-directory-ref */
export const SkillCacheDirectory = Context.Reference<Option.Option<string>>(
  "vite-plus-adopt/SkillCacheDirectory",
  { defaultValue: Option.none },
);

/**
 * @hime5 vite-plus-adopt.install-skills.skill-cache-directory
 * @internal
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
