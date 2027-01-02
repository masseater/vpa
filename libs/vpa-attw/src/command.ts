import { commandOf } from "@r_masseater/vpa/run";

import { attw } from "./attw-tool.ts";

/**
 * @hime5 vpa-attw.command
 * @internal
 */
export const command: ReturnType<typeof commandOf> = commandOf(attw());
