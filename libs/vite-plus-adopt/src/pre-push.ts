import { Boolean as Bool, Effect } from "effect";

import { checkPushedRefs } from "#/check-pushed-refs/index.ts";
import type { CommandEffect } from "#/command.ts";
import { mergeRemote } from "#/merge-remote/index.ts";

/** @internal */
export const prePush = (root: string): CommandEffect =>
  checkPushedRefs(root).pipe(
    Effect.flatMap((updatesBranch) =>
      Bool.match(updatesBranch, { onFalse: () => Effect.void, onTrue: () => mergeRemote(root) }),
    ),
  );
