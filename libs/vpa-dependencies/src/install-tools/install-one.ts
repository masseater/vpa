import { checksFailed } from "@r_masseater/vpa";
import { Array as Arr, Effect, Option, Record as Rec, pipe } from "effect";

import { unpacked } from "./cached.ts";
import type { InstallError, InstallServices } from "./cached.ts";
import { archiveOf } from "./download.ts";
import { findExecutable } from "./find-executable.ts";
import type { Executable } from "./find-executable.ts";
import type { Lock } from "./lock.ts";
import type { Planned } from "./plan.ts";
import { knownAsset, releasedAsset } from "./resolve-asset.ts";
import type { Resolved } from "./resolve-asset.ts";

type VpaError = ReturnType<typeof checksFailed>;

/**
 * @hime5 vpa-dependencies.install-one.place
 * @internal
 */
export interface Place {
  readonly root: string;
  readonly cache: string;
  readonly lock: Lock;
}

/**
 * @hime5 vpa-dependencies.install-one.installed
 * @internal
 */
export interface Installed {
  readonly directory: string;
  readonly executables: readonly Executable[];
  readonly recorded: Lock;
}

const installFrom =
  ({ root, cache, lock }: Place, planned: Planned) =>
  ({ url, listed }: Resolved): Effect.Effect<Installed, InstallError, InstallServices> =>
    Effect.gen(function* install() {
      const pin = Rec.get({ ...listed, ...lock }, url);
      const archive = yield* archiveOf(planned, url, pin);
      const directory = yield* unpacked(cache, planned, archive);
      const found = yield* pipe(
        planned.bins,
        Effect.forEach(findExecutable(root, directory), { concurrency: 1 }),
      );
      return {
        directory,
        executables: Arr.getSomes(found),
        recorded: { ...listed, [url]: archive.sha256 },
      };
    });

const missingFrom = ({ bins }: Planned, { executables }: Installed): readonly string[] =>
  Arr.difference(
    bins,
    pipe(
      executables,
      Arr.map(({ name }) => name),
    ),
  );

const isSettled =
  (planned: Planned) =>
  (installed: Installed): boolean =>
    Option.isSome(planned.url) || Arr.isReadonlyArrayEmpty(missingFrom(planned, installed));

const whole =
  (planned: Planned) =>
  (installed: Installed): Effect.Effect<Installed, VpaError> =>
    Arr.match(missingFrom(planned, installed), {
      onEmpty: () => Effect.succeed(installed),
      onNonEmpty: (missing) =>
        Effect.fail(
          checksFailed(
            `${planned.name}@${planned.version} has no executable file ${Arr.join(missing, ", ")} in its archive, unpacked at ${installed.directory}; name the files to link in "bin"`,
          ),
        ),
    });

/** @internal */
export const installOne =
  (place: Place) =>
  (planned: Planned): Effect.Effect<Installed, InstallError, InstallServices> =>
    Effect.gen(function* one() {
      const install = installFrom(place, planned);
      const known = yield* knownAsset(planned, place.lock).pipe(
        Option.map(install),
        Effect.transposeOption,
      );
      const installed = yield* known.pipe(
        Option.filter(isSettled(planned)),
        Option.match({
          onNone: () => releasedAsset(planned, place.lock).pipe(Effect.flatMap(install)),
          onSome: Effect.succeed,
        }),
      );
      return yield* whole(planned)(installed);
    });
