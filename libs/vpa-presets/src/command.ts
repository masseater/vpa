import { commandOf } from "@r_masseater/vpa/run";

import { bannedFiles } from "./banned-files.ts";

/**
 * @hime5 vpa-presets.command
 * @internal
 */
export const command: ReturnType<typeof commandOf> = commandOf(bannedFiles());
