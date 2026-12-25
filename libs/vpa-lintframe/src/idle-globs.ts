import { matcher } from "@r_masseater/quinvaro/glob";
import { Array as Arr, Option, Result, String as Str, pipe } from "effect";

import type { Place } from "./layers.ts";
import type { Misfit } from "./misfit.ts";

/** @hime5 vpa-lintframe.idle-globs.is-met */
type IsMet = (path: string) => boolean;

/**
 * @hime5 vpa-lintframe.idle-globs.glob-list
 * @internal
 */
export interface GlobList {
  readonly at: Place;
  readonly globs: readonly string[];
  readonly together: readonly string[];
}

/** @hime5 vpa-lintframe.idle-globs.line */
interface Line {
  readonly glob: string;
  readonly pattern: string;
  readonly counts: IsMet;
  readonly otherwise: string;
}

/** @hime5 vpa-lintframe.idle-globs.bringing-back */
const BRINGING_BACK = "!";

const bringsBack = Str.startsWith(BRINGING_BACK);

const withoutMark = Str.slice(BRINGING_BACK.length);

const broughtBackBy = (glob: string): Result.Result<string, string> => {
  if (bringsBack(glob)) {
    return Result.succeed(withoutMark(glob));
  }
  return Result.fail(glob);
};

const linesOf = ({ globs, together }: GlobList): readonly Line[] => {
  const [bringing, taking] = pipe(together, Arr.partition(broughtBackBy));
  const isTaken = matcher(taking);
  const isBroughtBack = matcher(bringing);
  return pipe(
    globs,
    Arr.map((glob) => {
      if (bringsBack(glob)) {
        return {
          glob,
          pattern: withoutMark(glob),
          counts: isTaken,
          otherwise: "当たるファイルに、ほかの行が 1 つも当たらない",
        };
      }
      return {
        glob,
        pattern: glob,
        counts: (path) => !isBroughtBack(path),
        otherwise: "当たるファイルを ! の行が全部戻している",
      };
    }),
  );
};

const whyIdle =
  (paths: readonly string[]) =>
  ({ glob, pattern, counts, otherwise }: Line): Option.Option<string> => {
    const isMet = matcher([pattern]);
    const isChanged = (path: string): boolean => isMet(path) && counts(path);
    if (pipe(paths, Arr.some(isChanged))) {
      return Option.none();
    }
    if (pipe(paths, Arr.some(isMet))) {
      return Option.some(`${glob} は効いていない。${otherwise}`);
    }
    return Option.some(`${glob} に当たる対象のファイルが無い`);
  };

/** @internal */
export const idleGlobs =
  (paths: readonly string[]) =>
  (list: GlobList): readonly Misfit[] =>
    pipe(
      linesOf(list),
      Arr.map(whyIdle(paths)),
      Arr.map((why, index) =>
        pipe(
          why,
          Option.map((told) => ({ at: [...list.at, index], told })),
        ),
      ),
      Arr.getSomes,
    );
