import { readWorkspaceManifest } from "@pnpm/workspace.workspace-manifest-reader";
import { name, version } from "@r_masseater/vite-plus-adopt/package.json" with { type: "json" };
import { Effect, Option, String as Str, pipe } from "effect";

import { attempt } from "#/shared/lib/attempt.ts";
import { checksFailed } from "#/shared/lib/errors.ts";
import type { VpToolsError } from "#/shared/lib/errors.ts";

const RANGE_PREFIX = /^[\^~]/u;

const pnpm = attempt("pnpm");

/** @internal */
export interface Versions {
  readonly installed: string;
  readonly declared: Option.Option<string>;
}

/** @internal */
export const staleProblem = ({ installed, declared }: Versions): Option.Option<string> =>
  pipe(
    declared,
    Option.map(Str.replace(RANGE_PREFIX, "")),
    Option.filter((exact) => exact !== installed),
    Option.map(
      (exact) =>
        `vpa ${installed} is installed, but the repository declares ${exact}, so the files it writes would not match what the current checks expect. Run \`vp install\`, then run \`vpa ci\` again.`,
    ),
  );

const declaredIn = (root: string): Effect.Effect<Option.Option<string>, VpToolsError> =>
  pnpm(() => readWorkspaceManifest(root)).pipe(
    Effect.map((workspace) =>
      pipe(
        Option.fromNullishOr(workspace),
        Option.flatMapNullishOr(({ catalog }) => catalog),
        Option.flatMapNullishOr((catalog) => catalog[name]),
      ),
    ),
  );

/** @internal */
export const guardInstalledVersion = (root: string): Effect.Effect<void, VpToolsError> =>
  declaredIn(root).pipe(
    Effect.map((declared) => staleProblem({ installed: version, declared })),
    Effect.flatMap(
      Option.match({
        onNone: () => Effect.void,
        onSome: (problem) => Effect.fail(checksFailed(problem)),
      }),
    ),
  );
