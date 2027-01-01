import { Array as Arr, Effect } from "effect";

import { checkPushedRefs } from "./check-pushed-refs/index.ts";
import type { GitServices, ToolError } from "./git-effect.ts";
import { mergeRemote } from "./merge-remote/index.ts";

/** @internal */
export const prePush = (root: string): Effect.Effect<void, ToolError, GitServices> =>
  checkPushedRefs(root).pipe(
    Effect.flatMap(
      Arr.match({
        onEmpty: () => Effect.void,
        onNonEmpty: (pushed) => mergeRemote(root, pushed),
      }),
    ),
  );
