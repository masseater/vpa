import { runMain } from "@r_masseater/masseater-utils/node-main";
import type { Effect } from "effect";

import type { CommandServices } from "#/shared/lib/command.ts";

/** @internal */
export const runCli = <Failure>(program: Effect.Effect<void, Failure, CommandServices>): void => {
  runMain("vpa")(program);
};
