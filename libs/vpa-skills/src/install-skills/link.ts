import { isInside, toPosix } from "@r_masseater/quinvaro";
import { checksFailed } from "@r_masseater/vpa";
import { placeLink } from "@r_masseater/vpa/download";
import { Array as Arr, Effect, FileSystem, Option, Path, Predicate, pipe } from "effect";
import type { PlatformError } from "effect";

import type { FileServices } from "./cached.ts";
import { pnpmLinkedNames } from "./pnpm-linked.ts";

type VpaError = ReturnType<typeof checksFailed>;

/**
 * @hime5 vpa-skills.link.link
 * @internal
 */
export interface Link {
  readonly source: string;
  readonly name: string;
  readonly target: string;
}

/**
 * @hime5 vpa-skills.link.link-error
 * @internal
 */
export type LinkError = Effect.Error<ReturnType<typeof placeLink>> | VpaError;

/**
 * @hime5 vpa-skills.link.link-services
 * @internal
 */
export type LinkServices = Effect.Services<ReturnType<typeof placeLink>>;

/**
 * @hime5 vpa-skills.link.skill-links
 * @internal
 */
export interface SkillLinks {
  readonly directory: string;
  readonly entries: readonly string[];
  readonly pnpm: readonly string[];
}

/** @hime5 vpa-skills.link.concurrency */
const CONCURRENCY = 8;

/** @internal */
export const readLinks = (root: string): Effect.Effect<SkillLinks, never, FileServices> =>
  Effect.gen(function* read() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const directory = path.join(root, ".agents", "skills");
    const entries = yield* fs.readDirectory(directory).pipe(Effect.orElseSucceed(() => []));
    const pnpm = yield* pnpmLinkedNames(directory);
    return { directory, entries, pnpm };
  });

const isMissing = ({ reason }: PlatformError.PlatformError): boolean =>
  Predicate.isTagged(reason, "NotFound");

const targetOf = (link: string): Effect.Effect<Option.Option<string>, VpaError, FileServices> =>
  Effect.gen(function* target() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const found = yield* fs.readLink(link);
    return Option.some(path.resolve(path.dirname(link), found));
  }).pipe(
    Effect.catchIf(isMissing, () => Effect.succeedNone),
    Effect.mapError(() =>
      checksFailed(
        `${link} is no link, so "skills" cannot replace it; move it away or take its name out of "skills"`,
      ),
    ),
  );

const bring = (place: string, target: string): Effect.Effect<void, LinkError, LinkServices> =>
  Effect.gen(function* bringLink() {
    const path = yield* Path.Path;
    const found = yield* targetOf(place);
    if (!Option.contains(found, path.resolve(target))) {
      yield* placeLink(target, place);
    }
  });

/** @internal */
export const linkInto =
  ({ directory, pnpm }: SkillLinks) =>
  ({ name, target }: Link): Effect.Effect<void, LinkError, LinkServices> => {
    if (Arr.contains(pnpm, name)) {
      return Effect.fail(
        checksFailed(`pnpm already links ${name} into .agents/skills. Take it from one place.`),
      );
    }
    return Path.Path.pipe(Effect.flatMap((path) => bring(path.join(directory, name), target)));
  };

const leadsInto =
  (directories: readonly string[]) =>
  (link: string): Effect.Effect<boolean, never, FileSystem.FileSystem> =>
    Effect.gen(function* leads() {
      const fs = yield* FileSystem.FileSystem;
      const target = yield* fs.readLink(link);
      return pipe(
        directories,
        Arr.some((directory) => isInside(toPosix(directory))(toPosix(target))),
      );
    }).pipe(Effect.orElseSucceed(() => false));

/** @internal */
export const unlinkOthers = (
  { directory, entries, pnpm }: SkillLinks,
  owners: readonly string[],
  links: readonly Link[],
): Effect.Effect<void, PlatformError.PlatformError, FileServices> =>
  Effect.gen(function* unlink() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const kept = pipe(
      links,
      Arr.map(({ name }) => name),
    );
    const others = pipe(
      entries,
      Arr.difference([...kept, ...pnpm]),
      Arr.map((name) => path.join(directory, name)),
    );
    const own = yield* Effect.filter(others, leadsInto(owners), { concurrency: CONCURRENCY });
    yield* Effect.forEach(own, (link) => fs.remove(link, { force: true }), {
      concurrency: 1,
      discard: true,
    });
  });
