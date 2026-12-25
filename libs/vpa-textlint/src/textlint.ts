import type { installAll, mergeOutcomes } from "@r_masseater/vpa";
import { Array as Arr, Effect } from "effect";
import type { FileSystem, Path } from "effect";

import type { Settings } from "./settings.ts";
import { lintFile } from "./text-file.ts";
import { descriptorOf } from "./textlint-descriptor.ts";

type Outcome = ReturnType<typeof mergeOutcomes>;

type ToolError = Effect.Error<typeof installAll>;

/** @hime5 vpa-textlint.textlint.concurrency */
const CONCURRENCY = 8;

/** @hime5 vpa-textlint.textlint.linting */
interface Linting {
  readonly root: string;
  readonly settings: Settings;
  readonly files: readonly string[];
}

/** @internal */
export const lintFiles = ({
  root,
  settings,
  files,
}: Linting): Effect.Effect<Outcome, ToolError, FileSystem.FileSystem | Path.Path> =>
  Effect.gen(function* lint() {
    const descriptor = yield* descriptorOf(root, settings);
    const { reportUnusedDirectives } = settings;
    const linter = { root, options: descriptor.toKernelOptions(), reportUnusedDirectives };
    const found = yield* Effect.forEach(files, lintFile(linter), { concurrency: CONCURRENCY });
    const rules = descriptor.rule.descriptors.length;
    return { findings: Arr.flatten(found), files: files.length, rules };
  });
