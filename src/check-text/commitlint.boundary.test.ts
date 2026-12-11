import { RuleConfigSeverity } from "@commitlint/types";
import { layer as fixtureLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { assertFalse, assertTrue } from "@effect/vitest/utils";
import { Array as Arr, Effect, FileSystem, Path, Record as Rec, String as Str } from "effect";
import type { PlatformError, Scope } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

import type { CommitlintConfig } from "#/config/index.ts";
import type { VpToolsError } from "#/errors.ts";
import { formatFindings } from "#/report.ts";
import type { Report } from "#/report.ts";

import { lintCommitMessageFile } from "./commitlint.ts";

/** @hime5 vite-plus-adopt.test.commitlint.fixture-services */
type FixtureServices =
  | ChildProcessSpawner.ChildProcessSpawner
  | FileSystem.FileSystem
  | Path.Path
  | Scope.Scope;

const lines = (...rows: readonly string[]): string => `${Arr.join(rows, "\n")}\n`;

const directoryWith = (
  files: Readonly<Record<string, string>>,
): Effect.Effect<string, never, FixtureServices> =>
  Effect.gen(function* directory() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
    const root = yield* fs
      .makeTempDirectoryScoped({ prefix: "vite-plus-adopt-" })
      .pipe(Effect.orDie);
    yield* Effect.forEach(
      Rec.toEntries(files),
      ([file, source]) => {
        const target = path.join(root, file);
        return fs
          .makeDirectory(path.dirname(target), { recursive: true })
          .pipe(Effect.andThen(fs.writeFileString(target, source)));
      },
      { concurrency: 1 },
    ).pipe(Effect.orDie);
    yield* spawner
      .exitCode(ChildProcess.make("git", ["init", "-q"], { cwd: root }))
      .pipe(Effect.orDie);
    return root;
  });

/** @hime5 vite-plus-adopt.test.commitlint.type-enum-config */
const TYPES = {
  rules: { "type-enum": [RuleConfigSeverity.Error, "always", ["feat", "fix"]] },
} as const;

const lintMessage = (
  config: CommitlintConfig,
  message: string,
): Effect.Effect<Report, VpToolsError | PlatformError.PlatformError, FixtureServices> =>
  Effect.gen(function* lintFile() {
    const path = yield* Path.Path;
    const root = yield* directoryWith({ COMMIT_EDITMSG: message });
    return yield* lintCommitMessageFile(config, root, path.join(root, "COMMIT_EDITMSG"));
  });

/** @hime5 vite-plus-adopt.test.commitlint.accepts-a-message */
const acceptsAMessage = Effect.gen(function* acceptsAMessage() {
  assertTrue((yield* lintMessage(TYPES, "feat: add a check\n")).valid);
});

/** @hime5 vite-plus-adopt.test.commitlint.rejects-a-message */
const rejectsAMessage = Effect.gen(function* rejectsAMessage() {
  const report = yield* lintMessage(TYPES, "chore: tidy\n");
  assertFalse(report.valid);
  assertTrue(Str.includes("type-enum")(formatFindings(report.findings)));
});

/** @hime5 vite-plus-adopt.test.commitlint.ignores-comments */
const ignoresComments = Effect.gen(function* ignoresComments() {
  const report = yield* lintMessage(
    { rules: { "body-empty": [RuleConfigSeverity.Error, "always"] } },
    lines("fix: keep the fallback", "", "# Please enter the commit message"),
  );
  assertTrue(report.valid);
});

/** @hime5 vite-plus-adopt.test.commitlint.japanese-script-config */
const JAPANESE = {
  rules: {
    "subject-script": [RuleConfigSeverity.Error, "always", ["Hiragana", "Katakana", "Han"]],
  },
} as const;

/** @hime5 vite-plus-adopt.test.commitlint.accepts-a-script */
const acceptsAScript = Effect.gen(function* acceptsAScript() {
  assertTrue((yield* lintMessage(JAPANESE, "fix: 検査を足す\n")).valid);
});

/** @hime5 vite-plus-adopt.test.commitlint.rejects-another-script */
const rejectsAnotherScript = Effect.gen(function* rejectsAnotherScript() {
  const report = yield* lintMessage(JAPANESE, "fix: add a check\n");
  assertFalse(report.valid);
  assertTrue(
    Str.includes("subject must contain a character of Hiragana, Katakana, Han")(
      formatFindings(report.findings),
    ),
  );
});

/** @hime5 vite-plus-adopt.test.commitlint.rejects-a-named-script */
const rejectsANamedScript = Effect.gen(function* rejectsANamedScript() {
  const report = yield* lintMessage(
    { rules: { "subject-script": [RuleConfigSeverity.Error, "never", ["Cyrillic"]] } },
    "fix: привет\n",
  );
  assertFalse(report.valid);
});

layer(fixtureLayer)("linting commit messages", (it) => {
  it.effect("accepts a message that follows the rules", () => acceptsAMessage);

  it.effect("rejects a message that breaks a rule and names the rule", () => rejectsAMessage);

  it.effect("accepts a subject written in a configured script", () => acceptsAScript);

  it.effect("rejects a subject without a configured script", () => rejectsAnotherScript);

  it.effect("rejects a subject that uses a script it must not use", () => rejectsANamedScript);

  it.effect("ignores the comment lines git adds to the message file", () => ignoresComments);
});
