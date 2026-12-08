import { Effect, Layer, Option } from "effect";
import type { Stdio } from "effect";
import { FetchHttpClient } from "effect/http";

import type { CommandEffect } from "#/command.ts";
import { installSkills } from "#/install-skills/index.ts";
import { installTools } from "#/install-tools/index.ts";
import { writeTo } from "#/output.ts";
import { writeGitHooks } from "#/write-git-hooks/index.ts";

/**
 * Count of written git hooks below which nothing is reported.
 * @hime5 vite-plus-adopt.prepare.none
 */
const NONE = 0;

/**
 * Prints how many items were linked into a destination, and stays silent when nothing was linked.
 */
const reportLinked =
  (what: string, destination: string) =>
  (count: Option.Option<number>): Effect.Effect<void, never, Stdio.Stdio> =>
    Option.match(count, {
      onNone: () => Effect.void,
      onSome: (linked) => writeTo("stdout", `Linked ${linked} ${what} into ${destination}\n`),
    });

/**
 * Install-time step that links agent skills and tool binaries and writes the git hooks, reporting
 * each.
 * @internal
 */
export const prepare = (root: string): CommandEffect =>
  Layer.build(FetchHttpClient.layer).pipe(
    Effect.flatMap((context) =>
      Effect.provideContext(
        Effect.gen(function* prepareAll() {
          const skills = yield* installSkills(root);
          yield* reportLinked("skills", ".agents/skills")(skills);
          const tools = yield* installTools(root);
          yield* reportLinked("tools", "node_modules/.bin")(tools);
          const hooks = yield* writeGitHooks(root);
          yield* reportLinked(
            "git hooks",
            ".vite-hooks",
          )(Option.liftPredicate(hooks, (count) => count > NONE));
        }),
        context,
      ),
    ),
    Effect.scoped,
  );
