import type { defineTool } from "@r_masseater/vpa";
import { Console, Effect } from "effect";

import { installSkills } from "./install-skills/index.ts";
import type { Settings } from "./settings.ts";

type InstallRun = NonNullable<
  Parameters<typeof defineTool<string, Settings, unknown>>[0]["install"]
>;

/** @internal */
export const install: InstallRun = ({ root, settings }) =>
  installSkills(root, settings).pipe(
    Effect.flatMap((count) => Console.log(`Linked ${String(count)} skills into .agents/skills`)),
  );
