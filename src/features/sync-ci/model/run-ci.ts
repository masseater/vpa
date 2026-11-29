import { Effect } from "effect";

import type { CommandEffect } from "#/shared/lib/command.ts";

import { guardInstalledVersion } from "./installed-version.ts";
import { syncCi } from "./sync-ci.ts";

/** @internal */
export const runCi = (root: string): CommandEffect =>
  guardInstalledVersion(root).pipe(Effect.andThen(syncCi(root)));
