import { Effect } from "effect";

import type { linkSkills } from "./install-skills.ts";

export type { Linked } from "./install-skills.ts";

/** @internal */
export const installSkills: typeof linkSkills = (root, settings) =>
  Effect.promise(() => import("./install-skills.ts")).pipe(
    Effect.flatMap((installer) => installer.linkSkills(root, settings)),
  );
