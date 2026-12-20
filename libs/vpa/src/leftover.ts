import { readRawPackageJson } from "@r_masseater/node-repo/kestrion/npm";
import { Array as Arr, Effect, Path, Record as Rec, pipe } from "effect";
import type { FileSystem, PlatformError } from "effect";
import type { ChildProcessSpawner } from "effect/process";

import type { Finding } from "./diagnostic.ts";
import { listGitFiles } from "./git.ts";
import type { RegisteredTool } from "./tool.ts";

/** @hime5 vpa.leftover.rule */
const RULE = "config-outside-vite-config";

/** @hime5 vpa.leftover.manifest */
const MANIFEST = "package.json";

/** @hime5 vpa.leftover.concurrency */
const CONCURRENCY = 8;

const globsOf = (patterns: readonly string[]): readonly string[] =>
  pipe(
    patterns,
    Arr.map((pattern) => `:(glob)${pattern}`),
  );

const fileFinding =
  (tool: RegisteredTool) =>
  (file: string): Finding => ({
    rule: RULE,
    file,
    message: `${tool.name}: vite.config.ts の外に設定ファイルがある。必要な設定を vite.config.ts の ${tool.key} に移して消す`,
  });

const keyFinding =
  (tool: RegisteredTool, file: string) =>
  (key: string): Finding => ({
    rule: RULE,
    file,
    message: `${tool.name}: package.json の ${key} に設定がある。必要な設定を vite.config.ts の ${tool.key} に移して消す`,
  });

/**
 * @hime5 vpa.leftover.leftover-effect
 * @stability experimental
 */
export type LeftoverEffect = Effect.Effect<
  readonly Finding[],
  PlatformError.PlatformError,
  ChildProcessSpawner.ChildProcessSpawner | FileSystem.FileSystem | Path.Path
>;

const manifestFindings = (tool: RegisteredTool, root: string): LeftoverEffect =>
  Effect.gen(function* manifests() {
    if (Arr.isReadonlyArrayEmpty(tool.ownManifestKeys)) {
      return [];
    }
    const path = yield* Path.Path;
    const files = yield* listGitFiles(root, globsOf([`**/${MANIFEST}`]));
    const perFile = yield* Effect.forEach(
      files,
      (file) =>
        readRawPackageJson(path.dirname(path.join(root, file))).pipe(
          Effect.map((manifest) => Rec.keys(manifest)),
          Effect.orElseSucceed((): readonly string[] => []),
          Effect.map((keys) =>
            pipe(
              keys,
              Arr.filter((key) => Arr.contains(tool.ownManifestKeys, key)),
              Arr.map(keyFinding(tool, file)),
            ),
          ),
        ),
      { concurrency: CONCURRENCY },
    );
    return Arr.flatten(perFile);
  });

/** @stability experimental */
export const leftoverFindings = (tool: RegisteredTool, root: string): LeftoverEffect =>
  Effect.gen(function* leftovers() {
    const files = yield* Arr.match(tool.ownConfigFiles, {
      onEmpty: () => Effect.succeed<readonly string[]>([]),
      onNonEmpty: (patterns) => listGitFiles(root, globsOf(patterns)),
    });
    const keys = yield* manifestFindings(tool, root);
    return [...pipe(files, Arr.map(fileFinding(tool))), ...keys];
  });
