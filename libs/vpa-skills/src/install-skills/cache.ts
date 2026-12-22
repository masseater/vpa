import type { checksFailed } from "@r_masseater/vpa";
import { vpaCacheDirectory } from "@r_masseater/vpa/download";
import { Context, Effect, Option } from "effect";
import type { Path } from "effect";

type VpaError = ReturnType<typeof checksFailed>;

/** @hime5 vpa-skills.install-skills.skill-cache-directory-ref */
export const SkillCacheDirectory = Context.Reference<Option.Option<string>>(
  "vpa-skills/SkillCacheDirectory",
  { defaultValue: Option.none },
);

/**
 * @hime5 vpa-skills.install-skills.skill-cache-directory
 * @internal
 */
export const skillCacheDirectory: Effect.Effect<string, VpaError, Path.Path> = Effect.gen(
  function* skillCache() {
    const configured = yield* SkillCacheDirectory;
    if (Option.isSome(configured)) {
      return configured.value;
    }
    return yield* vpaCacheDirectory("skills");
  },
);
