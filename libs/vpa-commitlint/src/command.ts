import { commandOf } from "@r_masseater/vpa/run";

import { commitlint } from "./index.ts";

/**
 * @hime5 vpa-commitlint.command
 * @internal
 */
export const command: ReturnType<typeof commandOf> = commandOf(commitlint());
