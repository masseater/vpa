import { localDirectory } from "@r_masseater/node-repo/local-state";

/** @internal */
export const vpaCacheDirectory = (
  subdirectory: string,
): ReturnType<typeof localDirectory<never, never>> =>
  localDirectory({ owner: "vpa", name: subdirectory });
