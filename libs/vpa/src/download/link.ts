import { run } from "@r_masseater/node-repo/process";
import { Effect, FileSystem, Path, Predicate } from "effect";
import type { PlatformError } from "effect";
import { SecureRandom } from "effect/crypto";

import type { ToolServices } from "#/define-tool/index.ts";

/** @hime5 vpa.link.link-error */
type LinkError = Effect.Error<ReturnType<typeof run>> | PlatformError.PlatformError;

/** @hime5 vpa.link.kind */
interface Kind {
  readonly make: (target: string, link: string) => Effect.Effect<void, LinkError, ToolServices>;
  readonly clear: (link: string) => Effect.Effect<void, LinkError, ToolServices>;
  readonly goesAgain: (error: LinkError) => boolean;
}

/** @hime5 vpa.link.retries */
const RETRIES = 8;

const symlink: Kind = {
  make: (target, link) =>
    FileSystem.FileSystem.pipe(Effect.flatMap((fs) => fs.symlink(target, link))),
  clear: () => Effect.void,
  goesAgain: (error) =>
    Predicate.isTagged(error, "PlatformError") && Predicate.isTagged(error.reason, "NotFound"),
};

const junction: Kind = {
  make: (target, link) => Effect.asVoid(run("cmd.exe", ["/d", "/c", "mklink", "/J", link, target])),
  clear: (link) =>
    FileSystem.FileSystem.pipe(Effect.flatMap((fs) => fs.remove(link, { force: true }))),
  goesAgain: () => true,
};

const kindHere = (): Kind => {
  if (process.platform === "win32") {
    return junction;
  }
  return symlink;
};

/** @stability experimental */
export const placeLink: (
  target: string,
  link: string,
) => Effect.Effect<void, LinkError, ToolServices> = Effect.fn(function* placeLink(
  target: string,
  link: string,
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const { make, clear, goesAgain } = kindHere();
  const directory = path.dirname(link);
  const place = Effect.suspend(() => {
    const staged = path.join(directory, `.${path.basename(link)}.${SecureRandom.uuidV4Unsafe()}`);
    return Effect.acquireUseRelease(
      make(target, staged),
      () => clear(link).pipe(Effect.andThen(fs.rename(staged, link))),
      () => fs.remove(staged, { force: true }).pipe(Effect.ignore({ log: "Debug" })),
    );
  });
  yield* fs
    .makeDirectory(directory, { recursive: true })
    .pipe(Effect.andThen(place), Effect.retry({ times: RETRIES, while: goesAgain }));
});
