import { Array as Arr, String as Str, pipe } from "effect";

/** @hime5 vpa-lintframe.addon.release-line.parts */
const PARTS = 2;

const releaseLineOf = (version: string): string =>
  pipe(version, Str.split("."), Arr.take(PARTS), Arr.join("."));

/** @internal */
export const sharesReleaseLine =
  (installed: string) =>
  (built: string): boolean =>
    releaseLineOf(built) === releaseLineOf(installed);
