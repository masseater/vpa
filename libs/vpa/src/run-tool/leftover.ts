import { PACKAGE_JSON_FILE } from "@r_masseater/glossary";
import { readRawPackageJson } from "@r_masseater/pnpm-files/npm";
import { Array as Arr, Effect, Path, Record as Rec, pipe } from "effect";

import type { RegisteredTool, ToolServices } from "#/define-tool/index.ts";
import type { ToolError } from "#/errors.ts";
import { listGitFiles } from "#/list-files/index.ts";

/** @hime5 vpa.leftover.concurrency */
const CONCURRENCY = 8;

const globsOf = (patterns: readonly string[]): readonly string[] =>
  pipe(
    patterns,
    Arr.map((pattern) => `:(glob)${pattern}`),
  );

/**
 * @hime5 vpa.leftover.leftovers
 * @stability experimental
 */
export type Leftovers = Effect.Effect<readonly string[], ToolError, ToolServices>;

const keysInManifests: (ownKeys: readonly string[], root: string) => Leftovers = Effect.fn(
  function* keysInManifests(ownKeys: readonly string[], root: string) {
    if (Arr.isReadonlyArrayEmpty(ownKeys)) {
      return [];
    }
    const path = yield* Path.Path;
    const files = yield* listGitFiles(root, globsOf([`**/${PACKAGE_JSON_FILE}`]));
    const perFile = yield* Effect.forEach(
      files,
      (file) =>
        readRawPackageJson(path.dirname(path.join(root, file))).pipe(
          Effect.map((manifest) => Rec.keys(manifest)),
          Effect.orElseSucceed((): readonly string[] => []),
          Effect.map((keys) =>
            pipe(
              keys,
              Arr.intersection(ownKeys),
              Arr.map((key) => `${file} の ${key}`),
            ),
          ),
        ),
      { concurrency: CONCURRENCY },
    );
    return Arr.flatten(perFile);
  },
);

/** @stability experimental */
export const leftoversOf: (request: RegisteredTool, root: string) => Leftovers = Effect.fn(
  function* leftoversOf({ ownConfigFiles, ownManifestKeys }: RegisteredTool, root: string) {
    const files = yield* Arr.match(ownConfigFiles, {
      onEmpty: () => Effect.succeed<readonly string[]>([]),
      onNonEmpty: (patterns) => listGitFiles(root, globsOf(patterns)),
    });
    const keys = yield* keysInManifests(ownManifestKeys, root);
    return [...files, ...keys];
  },
);
