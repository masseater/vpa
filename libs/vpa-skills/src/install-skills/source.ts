import { localDirectory, once } from "@r_masseater/node-repo/local-state";
import { baseName, parent, reasonOf } from "@r_masseater/quinvaro";
import { checksFailed } from "@r_masseater/vpa";
import {
  Array as Arr,
  Effect,
  FileSystem,
  Option,
  Path,
  PlatformError,
  Schedule,
  String as Str,
  pipe,
} from "effect";
import type { Scope } from "effect";

import type { RemoteSkillSource } from "#/settings.ts";

import { placeOf, readCached } from "./cached.ts";
import type { Cached, FileServices } from "./cached.ts";
import type { DownloadServices, Pin } from "./download.ts";
import type { FillError } from "./fill.ts";
import type { Link } from "./link.ts";
import type { Wanted } from "./select.ts";

/**
 * @hime5 vpa-skills.source.declared
 * @internal
 */
export interface Declared {
  readonly repository: string;
  readonly source: RemoteSkillSource;
}

/** @hime5 vpa-skills.source.repair */
interface Repair {
  readonly entry: string;
  readonly wanted: Wanted;
  readonly fill: (into: string) => Effect.Effect<void, FillError, DownloadServices>;
}

/** @hime5 vpa-skills.source.short-commit */
const SHORT_COMMIT = 7;

/** @hime5 vpa-skills.source.whole-repository */
const WHOLE_REPOSITORY: readonly string[] = [""];

/** @hime5 vpa-skills.source.fresh */
const FRESH = "fresh";

/** @hime5 vpa-skills.source.until-claimed */
const UNTIL_CLAIMED = { schedule: Schedule.spaced("200 millis"), until: Option.isSome };

/** @hime5 vpa-skills.install-skills.source.local-state-module */
const LOCAL_STATE_MODULE = "localState";

const isWhole = ({ broken }: Cached): boolean => Arr.isReadonlyArrayEmpty(broken);

const isUnusableLock = (error: FillError): error is PlatformError.PlatformError =>
  PlatformError.isPlatformError(error) && error.reason.module === LOCAL_STATE_MODULE;

const wantedFrom = ({ repository, source }: Declared): Wanted => {
  const { commit, root, skills } = source;
  const label = `${repository}@${Str.takeLeft(SHORT_COMMIT)(commit)}`;
  return pipe(
    Option.fromNullishOr(root),
    Option.map(Arr.ensure),
    Option.match({
      onNone: () => ({ label, roots: WHOLE_REPOSITORY, skills }),
      onSome: (roots) => ({ label: `${label} under ${Arr.join(roots, ", ")}`, roots, skills }),
    }),
  );
};

const filledFrom =
  (pin: Pin) =>
  (into: string): Effect.Effect<void, FillError, DownloadServices> =>
    Effect.promise(() => import("./fill.ts")).pipe(
      Effect.flatMap(({ fillFrom }) => fillFrom(pin)(into)),
    );

const stagingFor = (
  entry: string,
): Effect.Effect<string, PlatformError.PlatformError, FileServices | Scope.Scope> =>
  Effect.gen(function* staging() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const directory = `${entry}.repair`;
    const cleared = fs.remove(directory, { recursive: true, force: true });
    yield* Effect.acquireRelease(cleared, () => Effect.ignore(cleared));
    yield* fs.makeDirectory(path.join(directory, FRESH), { recursive: true });
    return directory;
  });

const swapIn =
  (staging: string, entry: string) =>
  (part: string): Effect.Effect<void, PlatformError.PlatformError, FileServices> =>
    Effect.gen(function* swap() {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const place = path.join(entry, part);
      const aside = yield* fs.makeTempDirectory({ directory: staging });
      yield* fs.makeDirectory(path.dirname(place), { recursive: true });
      yield* fs.rename(place, path.join(aside, "broken")).pipe(Effect.ignore);
      yield* fs.rename(path.join(staging, FRESH, part), place);
    });

const repaired = ({
  entry,
  wanted,
  fill,
}: Repair): Effect.Effect<void, FillError, DownloadServices> =>
  Effect.gen(function* repair() {
    const cached = yield* readCached(wanted)(entry);
    if (isWhole(cached)) {
      return;
    }
    const path = yield* Path.Path;
    const staging = yield* stagingFor(entry);
    yield* fill(path.join(staging, FRESH));
    yield* Effect.forEach(cached.broken, swapIn(staging, entry), { concurrency: 1, discard: true });
  }).pipe(Effect.scoped);

const unkept =
  (declared: Declared, cache: string) =>
  (reason: unknown): ReturnType<typeof checksFailed> =>
    checksFailed(
      `${declared.repository} cannot be kept under ${cache}, check that it is writable: ${reasonOf(reason)}`,
    );

/** @internal */
export const resolveRemote =
  (cache: string) =>
  (declared: Declared): Effect.Effect<readonly Link[], FillError, DownloadServices> =>
    Effect.gen(function* resolve() {
      const path = yield* Path.Path;
      const { repository, source } = declared;
      const place = {
        in: path.join(cache, parent(repository)),
        name: `${baseName(repository)}@${source.commit}`,
      };
      const wanted = wantedFrom(declared);
      const fill = filledFrom({ repository, commit: source.commit });
      const entry = yield* localDirectory({ ...place, fill });
      const read = readCached(wanted)(entry);
      const claimed = once(place, repaired({ entry, wanted, fill })).pipe(
        Effect.repeat(UNTIL_CLAIMED),
      );
      const { skills } = yield* read.pipe(
        Effect.filterOrElse(isWhole, () => claimed.pipe(Effect.andThen(read))),
        Effect.filterOrFail(isWhole, () =>
          checksFailed(`files of ${entry} went away during the install; run it again`),
        ),
      );
      return yield* Effect.forEach(
        skills,
        (skill) =>
          placeOf(entry, skill).pipe(
            Effect.map((target): Link => ({ source: repository, name: skill.name, target })),
          ),
        { concurrency: 1 },
      );
    }).pipe(
      Effect.catchIf(isUnusableLock, (unusable) =>
        unusable.pipe(unkept(declared, cache), Effect.fail),
      ),
      Effect.catchDefect((defect) => Effect.fail(unkept(declared, cache)(defect))),
    );
