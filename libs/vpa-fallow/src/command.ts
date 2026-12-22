import { commandOf } from "@r_masseater/vpa/run";

import { fallow } from "./index.ts";

/**
 * @hime5 vpa-fallow.command
 * @internal
 */
export const command: ReturnType<typeof commandOf> = commandOf(fallow());
