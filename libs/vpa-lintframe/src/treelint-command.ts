import { commandOf } from "@r_masseater/vpa/run";

import { treelint } from "./treelint/index.ts";

/**
 * @hime5 vpa-lintframe.treelint-command
 * @internal
 */
export const command: ReturnType<typeof commandOf> = commandOf(treelint());
