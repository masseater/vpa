import { commandOf } from "@r_masseater/vpa/run";

import { textlint } from "./index.ts";

/**
 * @hime5 vpa-textlint.command
 * @internal
 */
export const command: ReturnType<typeof commandOf> = commandOf(textlint());
