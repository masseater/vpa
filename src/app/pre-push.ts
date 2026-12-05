import { Boolean as Bool, Effect } from "effect";

import { checkPushedRefs } from "#/features/check-pushed-refs/index.ts";
import { mergeRemote } from "#/features/merge-remote/index.ts";
import type { CommandEffect } from "#/shared/lib/command.ts";

/** @internal */
export const prePush = (root: string): CommandEffect =>
  checkPushedRefs(root).pipe(
    Effect.flatMap((updatesBranch) =>
      Bool.match(updatesBranch, { onFalse: () => Effect.void, onTrue: () => mergeRemote(root) }),
    ),
  );
