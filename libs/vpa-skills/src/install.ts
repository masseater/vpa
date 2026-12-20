import type { InstallRun } from "@r_masseater/vpa";
import { Console, Effect } from "effect";

import { installSkills } from "./install-skills/index.ts";
import type { Settings } from "./settings.ts";

/** @internal */
export const install: InstallRun<Settings> = ({ root, settings }) =>
  installSkills(root, settings).pipe(
    Effect.flatMap((count) => Console.log(`Linked ${String(count)} skills into .agents/skills`)),
  );
