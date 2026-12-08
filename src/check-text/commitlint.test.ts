import { RuleConfigSeverity } from "@commitlint/types";
import { layer as fixtureLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { assertFalse, assertTrue } from "@effect/vitest/utils";
import { Effect, Path, String as Str } from "effect";
import type { PlatformError } from "effect";

import type { CommitlintConfig } from "#/config/index.ts";
import type { VpToolsError } from "#/errors.ts";
import { directoryWith, lines } from "#/fixture.test.support.ts";
import type { FixtureServices } from "#/fixture.test.support.ts";
import { formatFindings } from "#/report.ts";
import type { Report } from "#/report.ts";

import { lintCommitMessageFile } from "./commitlint.ts";

/**
 * Config that allows only feat and fix commit types, for checking type acceptance and rejection.
 * @hime5 vite-plus-adopt.test.commitlint.type-enum-config
 */
const TYPES = {
  rules: { "type-enum": [RuleConfigSeverity.Error, "always", ["feat", "fix"]] },
} as const;

/** Writes a commit message to a temporary file and lints it with the given config. */
const lintMessage = (
  config: CommitlintConfig,
  message: string,
): Effect.Effect<Report, VpToolsError | PlatformError.PlatformError, FixtureServices> =>
  Effect.gen(function* lintFile() {
    const path = yield* Path.Path;
    const root = yield* directoryWith({ COMMIT_EDITMSG: message });
    return yield* lintCommitMessageFile(config, root, path.join(root, "COMMIT_EDITMSG"));
  });

/**
 * Checks that a message with an allowed type passes.
 * @hime5 vite-plus-adopt.test.commitlint.accepts-a-message
 */
const acceptsAMessage = Effect.gen(function* acceptsAMessage() {
  assertTrue((yield* lintMessage(TYPES, "feat: add a check\n")).valid);
});

/**
 * Checks that a disallowed type fails and the finding names the type-enum rule.
 * @hime5 vite-plus-adopt.test.commitlint.rejects-a-message
 */
const rejectsAMessage = Effect.gen(function* rejectsAMessage() {
  const report = yield* lintMessage(TYPES, "chore: tidy\n");
  assertFalse(report.valid);
  assertTrue(Str.includes("type-enum")(formatFindings(report.findings)));
});

/**
 * Checks that git comment lines in the message do not count as a body.
 * @hime5 vite-plus-adopt.test.commitlint.ignores-comments
 */
const ignoresComments = Effect.gen(function* ignoresComments() {
  const report = yield* lintMessage(
    { rules: { "body-empty": [RuleConfigSeverity.Error, "always"] } },
    lines("fix: keep the fallback", "", "# Please enter the commit message"),
  );
  assertTrue(report.valid);
});

/**
 * Config requiring the subject to contain Japanese characters, for checking the script rule.
 * @hime5 vite-plus-adopt.test.commitlint.japanese-script-config
 */
const JAPANESE = {
  rules: {
    "subject-script": [RuleConfigSeverity.Error, "always", ["Hiragana", "Katakana", "Han"]],
  },
} as const;

/**
 * Checks that a subject written in Japanese passes the script rule.
 * @hime5 vite-plus-adopt.test.commitlint.accepts-a-script
 */
const acceptsAScript = Effect.gen(function* acceptsAScript() {
  assertTrue((yield* lintMessage(JAPANESE, "fix: 検査を足す\n")).valid);
});

/**
 * Checks that an English subject fails with a message naming the required scripts.
 * @hime5 vite-plus-adopt.test.commitlint.rejects-another-script
 */
const rejectsAnotherScript = Effect.gen(function* rejectsAnotherScript() {
  const report = yield* lintMessage(JAPANESE, "fix: add a check\n");
  assertFalse(report.valid);
  assertTrue(
    Str.includes("subject must contain a character of Hiragana, Katakana, Han")(
      formatFindings(report.findings),
    ),
  );
});

/**
 * Checks that a subject in a forbidden script such as Cyrillic fails.
 * @hime5 vite-plus-adopt.test.commitlint.rejects-a-named-script
 */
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
