import { vpaCacheDirectory } from "@r_masseater/vpa/download";
import { Array as Arr, Effect, Record as Rec, pipe } from "effect";

import type { InstallError, InstallServices } from "./cached.ts";
import { installOne } from "./install-one.ts";
import type { Installed } from "./install-one.ts";
import { linkExecutables, unlinkOthers } from "./link-bin.ts";
import { readLock, recordPins } from "./lock.ts";
import type { Lock } from "./lock.ts";
import type { Planned } from "./plan.ts";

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
export const installPlanned =
  (root: string) =>
  (planned: readonly Planned[]): Effect.Effect<Linked, InstallError, InstallServices> =>
    Effect.gen(function* install() {
      const lock = yield* readLock(root);
      const cache = yield* vpaCacheDirectory("tools");
      const [installed, failures] = yield* Effect.partition(
        planned,
        installOne({ root, cache, lock }),
        { concurrency: CONCURRENCY },
      );
      const pins = newPins(installed, lock);
      yield* recordPins(root)(pins);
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
      return { count: executables.length, failures };
    });
