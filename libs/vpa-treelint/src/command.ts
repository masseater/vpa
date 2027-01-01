import { commandOf } from "@r_masseater/vpa/run";

import { treelint } from "./index.ts";

/**
 * @hime5 vpa-treelint.command
 * @internal
 */
export const command: ReturnType<typeof commandOf> = commandOf(treelint());
