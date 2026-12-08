import {
  Array as Arr,
  Effect,
  FileSystem,
  Option,
  Path,
  Predicate,
  Record as Rec,
  pipe,
} from "effect";
import type { PlatformError } from "effect";
import type { ChildProcessSpawner } from "effect/process";

import type { Check, CheckContext } from "#/check/index.ts";
import type { ToolSection } from "#/config/index.ts";
import { listGitFiles } from "#/git.ts";
import { parseJson } from "#/json.ts";
import { mergeReports, reportOf } from "#/report.ts";
import type { Finding } from "#/report.ts";

/**
 * Rule id reported for a tool's settings kept somewhere other than vite.config.ts.
 * @hime5 vite-plus-adopt.leftover-configs.rule
 */
const RULE = "config-outside-vite-config";

/**
 * Manifest file name whose fields may still hold settings of an adopted tool.
 * @hime5 vite-plus-adopt.leftover-configs.manifest
 */
const MANIFEST = "package.json";

/**
 * How many manifests are read at once while looking for leftover tool fields.
 * @hime5 vite-plus-adopt.leftover-configs.concurrency
 */
const CONCURRENCY = 8;

/**
 * A tool whose settings vpa moved into vite.config.ts, with the files and manifest fields that may
 * still configure it and what happens if they stay.
 * @internal
 */
export interface AdoptedTool {
  readonly section: ToolSection;
  readonly files: readonly string[];
  readonly manifestKeys: readonly string[];
  readonly effect: string;
}

/**
 * Where commitlint settings can linger outside vite.config.ts and why they change the rules
 * commitlint applies.
 * @hime5 vite-plus-adopt.leftover-configs.commitlint
 */
const COMMITLINT: AdoptedTool = {
  section: "commitlint",
  files: ["**/.commitlintrc*", "**/commitlint.config.*"],
  manifestKeys: ["commitlint"],
  effect:
    "commitlint loads it too and merges `commitlint` of vite.config.ts over it, so the rules in effect differ from what vite.config.ts shows.",
};

/**
 * Where textlint settings can linger outside vite.config.ts, which vpa ignores but editors still
 * read.
 * @hime5 vite-plus-adopt.leftover-configs.textlint
 */
const TEXTLINT: AdoptedTool = {
  section: "textlint",
  files: ["**/.textlintrc*", "**/.textlintignore"],
  manifestKeys: ["textlint"],
  effect:
    "vpa runs textlint with `textlint` of vite.config.ts and never reads it, while an editor or a hand-run textlint still does.",
};

/**
 * Where fallow settings can linger outside vite.config.ts, which vpa ignores but a hand-run fallow
 * still reads.
 * @hime5 vite-plus-adopt.leftover-configs.fallow
 */
const FALLOW: AdoptedTool = {
  section: "fallow",
  files: ["**/.fallowrc.json*", "**/fallow.toml", "**/.fallow.toml"],
  manifestKeys: [],
  effect:
    "vpa runs fallow with `fallow` of vite.config.ts and never reads it, while an editor or a hand-run fallow still does.",
};

/**
 * Tools moved into vite.config.ts, keyed by their section, so each check can look for its leftover
 * configs.
 * @internal
 * @hime5 vite-plus-adopt.leftover-configs.adopted-tools
 */
export const ADOPTED_TOOLS = { commitlint: COMMITLINT, textlint: TEXTLINT, fallow: FALLOW };

/**
 * Advice telling the user to move remaining settings into the tool's vite.config.ts section and
 * delete the old place.
 */
const moveHint = (tool: AdoptedTool): string =>
  `Move what is still needed into \`${tool.section}\` of vite.config.ts and delete it.`;

/** Builds the finding for a standalone config file of an adopted tool. */
const fileFinding =
  (tool: AdoptedTool) =>
  (file: string): Finding => ({
    rule: RULE,
    file,
    message: `This ${tool.section} config file sits outside vite.config.ts. ${tool.effect} ${moveHint(tool)}`,
  });

/** Builds the finding for a package.json field that still holds an adopted tool's settings. */
const keyFinding =
  (tool: AdoptedTool, file: string) =>
  (key: string): Finding => ({
    rule: RULE,
    file,
    message: `The \`${key}\` field holds ${tool.section} settings outside vite.config.ts. ${tool.effect} ${moveHint(tool)}`,
  });

/** Turns patterns into git pathspecs read as globs. */
const globsOf = (patterns: readonly string[]): readonly string[] =>
  pipe(
    patterns,
    Arr.map((pattern) => `:(glob)${pattern}`),
  );

/** Lists the top-level keys of a package.json text, or nothing when it is not a JSON object. */
const fieldsOf = (text: string): readonly string[] =>
  pipe(
    parseJson(text),
    Option.filter(Predicate.isObject),
    Option.map((manifest) => Rec.keys(manifest)),
    Option.getOrElse((): readonly string[] => []),
  );

/** Effect that lists leftover-config findings using git, the file system and paths. */
type LeftoverEffect = Effect.Effect<
  readonly Finding[],
  PlatformError.PlatformError,
  ChildProcessSpawner.ChildProcessSpawner | FileSystem.FileSystem | Path.Path
>;

/** Finds package.json files in the repository whose fields still configure the tool. */
const manifestFindings = (tool: AdoptedTool, { root }: CheckContext): LeftoverEffect =>
  Effect.gen(function* manifests() {
    if (Arr.isReadonlyArrayEmpty(tool.manifestKeys)) {
      return [];
    }
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const files = yield* listGitFiles(root, globsOf([`**/${MANIFEST}`]));
    const perFile = yield* Effect.forEach(
      files,
      (file) =>
        fs.readFileString(path.join(root, file)).pipe(
          Effect.orElseSucceed(() => ""),
          Effect.map((text) =>
            pipe(
              fieldsOf(text),
              Arr.filter((key) => Arr.contains(tool.manifestKeys, key)),
              Arr.map(keyFinding(tool, file)),
            ),
          ),
        ),
      { concurrency: CONCURRENCY },
    );
    return Arr.flatten(perFile);
  });

/** Collects both stray config files and package.json fields of one adopted tool. */
const leftoverFindings = (tool: AdoptedTool, context: CheckContext): LeftoverEffect =>
  Effect.gen(function* leftovers() {
    const files = yield* listGitFiles(context.root, globsOf(tool.files));
    const keys = yield* manifestFindings(tool, context);
    return [...pipe(files, Arr.map(fileFinding(tool))), ...keys];
  });

/**
 * Wraps a tool's check so that, when it reports, its report also lists settings left outside
 * vite.config.ts.
 * @internal
 */
export const withLeftoverConfigs =
  (tool: AdoptedTool, check: Check): Check =>
  (context) =>
    Effect.gen(function* adopted() {
      const report = yield* check(context);
      if (Option.isNone(report)) {
        return report;
      }
      const findings = yield* leftoverFindings(tool, context);
      return Option.some(mergeReports([reportOf(findings), report.value]));
    });
