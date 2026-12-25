import { Effect, Option } from "effect";

import type { Settings } from "#/settings.ts";

import type { InstallError, InstallServices } from "./install-one.ts";
import type { Linked } from "./install-tools.ts";
import { plannedTools } from "./planned-tools.ts";

export type { InstallError, InstallServices } from "./install-one.ts";
export { unlinkedTools } from "./linked-check.ts";

/** @internal */
export const installTools = (
  root: string,
  settings: Settings,
): Effect.Effect<Option.Option<Linked>, InstallError, InstallServices> =>
  plannedTools(settings).pipe(
    Effect.flatMap(
      Option.match({
        onNone: () => Effect.succeedNone,
        onSome: (planned) =>
          Effect.promise(() => import("./install-tools.ts")).pipe(
            Effect.flatMap(({ installPlanned }) => installPlanned(root)(planned)),
            Effect.asSome,
          ),
      }),
    ),
  );
