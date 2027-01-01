import type { matcher } from "@r_masseater/quinvaro/glob";
import { defineTool, givenFiles, listGitEntries } from "@r_masseater/vpa";
import type { mergeOutcomes } from "@r_masseater/vpa";
import { Array as Arr, Effect, Schema, Struct, pipe } from "effect";

import manifest from "#package.json" with { type: "json" };

type Finding = ReturnType<typeof mergeOutcomes>["findings"][number];

/** @hime5 vpa-presets.banned-files.globs */
const Globs = Schema.Array(Schema.String);

/** @hime5 vpa-presets.banned-files.settings */
const SettingsSchema = Schema.Array(
  Schema.Struct({
    preset: Schema.String,
    reason: Schema.String,
    files: Globs,
    excludeFiles: Globs,
  }),
);

type Settings = typeof SettingsSchema.Type;

declare module "vite" {
  interface UserConfig {
    readonly bannedFiles?: typeof SettingsSchema.Encoded;
  }
}

const findingsIn =
  (matches: typeof matcher, asked: readonly string[]) =>
  ({ preset, reason, files, excludeFiles }: Settings[number]): readonly Finding[] => {
    const isBanned = matches(files);
    const isExcluded = matches(excludeFiles);
    return pipe(
      asked,
      Arr.filter((file) => isBanned(file) && !isExcluded(file)),
      Arr.map((file) => ({
        rule: preset,
        file,
        message: `このファイルは置けない。「${reason}」。例外は作れないので、消すか、名前を変える`,
      })),
    );
  };

/** @hime5 vpa-presets.banned-files.tool */
const BANNED_FILES = defineTool({
  key: "bannedFiles",
  manifest,
  module: import.meta.url,
  settings: SettingsSchema,
  takes: "pathspecs",
  fixes: false,
  check: (context) =>
    Effect.gen(function* check() {
      const { root, settings } = context;
      const glob = yield* Effect.promise(() => import("@r_masseater/quinvaro/glob"));
      const entries = yield* listGitEntries(root, []);
      const listed = pipe(entries, Arr.map(Struct.get("path")));
      const asked = yield* givenFiles({ context, listed, isTarget: () => true });
      const findings = pipe(settings, Arr.flatMap(findingsIn(glob.matcher, asked)), Arr.dedupe);
      return { findings, files: asked.length, rules: settings.length };
    }),
});

/** @stability experimental */
export const bannedFiles = (): typeof BANNED_FILES => BANNED_FILES;
