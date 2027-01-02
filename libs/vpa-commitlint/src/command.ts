import { commandOf } from "@r_masseater/vpa/run";

import { commitlint } from "./commitlint-tool.ts";

/**
 * @hime5 vpa-commitlint.command
 * @internal
 */
export const command: ReturnType<typeof commandOf> = commandOf(commitlint());
