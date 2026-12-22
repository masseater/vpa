import { vpaCacheDirectory } from "@r_masseater/vpa/download";
import { Context, Effect, Option } from "effect";
import type { FileSystem, Path, PlatformError } from "effect";

/** @hime5 vpa-skills.install-skills.skill-cache-directory-ref */
export const SkillCacheDirectory = Context.Reference<Option.Option<string>>(
  "vpa-skills/SkillCacheDirectory",
  { defaultValue: Option.none },
);

/**
 * @hime5 vpa-skills.install-skills.skill-cache-directory
 * @internal
 */
export const skillCacheDirectory: Effect.Effect<
  string,
  PlatformError.PlatformError,
  FileSystem.FileSystem | Path.Path
> = Effect.gen(function* skillCache() {
  const configured = yield* SkillCacheDirectory;
  if (Option.isSome(configured)) {
    return configured.value;
  }
  return yield* vpaCacheDirectory("skills");
});
