import { failWithAll } from "@r_masseater/vpa";
import type { defineInstaller } from "@r_masseater/vpa";
import { Array as Arr, Console, Effect, pipe } from "effect";

import { installSkills } from "./install-skills/index.ts";
import type { Settings } from "./settings.ts";

type InstallRun = Parameters<typeof defineInstaller<string, Settings, unknown>>[0]["install"];

/** @internal */
export const install: InstallRun = ({ root, settings }) =>
  installSkills(root, settings).pipe(
    Effect.tap(({ count }) => Console.log(`Linked ${String(count)} skills into .agents/skills`)),
    Effect.flatMap(({ failures }) =>
      pipe(
        failures,
        Arr.map(({ message }) => message),
        failWithAll,
      ),
    ),
  );
