import { vpaCacheDirectory } from "@r_masseater/vpa/download";
import { Array as Arr, Effect, Option, Record as Rec, Result, pipe } from "effect";

import type { Settings } from "#/settings.ts";

import type { InstallError, InstallServices } from "./cached.ts";
import { installOne } from "./install-one.ts";
import type { Installed } from "./install-one.ts";
import { linkExecutables, unlinkOthers } from "./link-bin.ts";
import { changeLock, readLock } from "./lock.ts";
import type { Lock } from "./lock.ts";
import type { Planned } from "./plan.ts";
import { replacedPins } from "./replaced-pins.ts";

/**
 * @hime5 vpa-dependencies.install-tools.linked
 * @internal
 */
export interface Linked {
  readonly count: number;
  readonly failures: readonly InstallError[];
}

/** @hime5 vpa-dependencies.install-tools.concurrency */
const CONCURRENCY = 4;

const newPins = (installed: readonly Installed[], lock: Lock): Lock =>
  pipe(
    installed,
    Arr.flatMap(({ recorded }) => Rec.toEntries(recorded)),
    Arr.filter(([url]) => !Rec.has(lock, url)),
    Rec.fromEntries,
  );

/** @internal */
export const installPlanned = (
  root: string,
  settings: Settings,
): ((planned: readonly Planned[]) => Effect.Effect<Linked, InstallError, InstallServices>) =>
  Effect.fn(function* install(
    planned: readonly Planned[],
  ): Effect.fn.Return<Linked, InstallError, InstallServices> {
    const cache = yield* vpaCacheDirectory("tools");
    const read = yield* Effect.result(readLock(root));
    const lock = Result.getOrElse(read, (): Lock => ({}));
    const [installed, failures] = yield* Effect.partition(
      pipe(
        planned,
        Arr.filter(({ sha256 }) => Result.isSuccess(read) || Option.isSome(sha256)),
      ),
      installOne({ root, cache, lock }),
      { concurrency: CONCURRENCY },
    );
    yield* changeLock(root)({
      pins: newPins(installed, lock),
      replaced: replacedPins(settings, lock),
    });
    const executables = pipe(
      installed,
      Arr.flatMap((tool) => tool.executables),
    );
    yield* linkExecutables(root)(executables);
    yield* unlinkOthers(
      root,
      cache,
      pipe(
        planned,
        Arr.flatMap(({ bins }) => bins),
      ),
    );
    const unread = read.pipe(Result.getFailure, Option.toArray);
    return { count: executables.length, failures: [...unread, ...failures] };
  });
