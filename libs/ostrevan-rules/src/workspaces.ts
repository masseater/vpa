import type { Dependency } from "@r_masseater/ostrevan";
import { selects } from "@r_masseater/quinvaro/glob";
import { Array as Arr, String as Str, pipe } from "effect";

/** @hime5 ostrevan-rules.workspaces.manifest */
const MANIFEST = "package.json";

/** @hime5 ostrevan-rules.workspaces.current-directory */
const CURRENT_DIRECTORY = "./";

const manifestPattern = (glob: string): string => {
  const pattern = `${glob}/${MANIFEST}`;
  if (Str.startsWith(CURRENT_DIRECTORY)(pattern)) {
    return Str.slice(CURRENT_DIRECTORY.length)(pattern);
  }
  return pattern;
};

/** @internal */
export const inWorkspaces =
  (globs: readonly string[]) =>
  (dependency: Dependency): boolean =>
    selects(pipe(globs, Arr.map(manifestPattern)))(dependency.manifest);
