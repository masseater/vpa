import { RuleConfigSeverity } from "@commitlint/types";
import { layer as fixtureLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { assertFalse, assertInclude, assertTrue } from "@effect/vitest/utils";
import type { mergeOutcomes, checksFailed } from "@r_masseater/vpa";
import { Array as Arr, Effect, FileSystem, Path, Record as Rec, Schema, pipe } from "effect";
import type { Scope } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

import { lintCommitMessages } from "./commitlint.ts";
import { SettingsSchema } from "./settings.ts";
import type { Settings } from "./settings.ts";

type Outcome = ReturnType<typeof mergeOutcomes>;

type VpaError = ReturnType<typeof checksFailed>;

/** @hime5 vpa-commitlint.test.commitlint.fixture-services */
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
      .makeTempDirectoryScoped({ prefix: "vpa-commitlint-" })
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

/** @hime5 vpa-commitlint.test.commitlint.type-enum-config */
const TYPES = {
  rules: { "type-enum": [RuleConfigSeverity.Error, "always", ["feat", "fix"]] },
} as const;

const lintMessage = (
  config: Settings,
  message: string,
): Effect.Effect<Outcome, VpaError, FixtureServices> =>
  Effect.gen(function* lintFile() {
    const root = yield* directoryWith({});
    return yield* lintCommitMessages(config, root, [{ source: "COMMIT_EDITMSG", message }]);
  });

/** @hime5 vpa-commitlint.test.commitlint.accepts-a-message */
const acceptsAMessage = Effect.gen(function* acceptsAMessage() {
  const outcome = yield* lintMessage(TYPES, "feat: add a check\n");
  assertTrue(Arr.isReadonlyArrayEmpty(outcome.findings));
});

/** @hime5 vpa-commitlint.test.commitlint.rejects-a-message */
const rejectsAMessage = Effect.gen(function* rejectsAMessage() {
  const outcome = yield* lintMessage(TYPES, "chore: tidy\n");
  assertFalse(Arr.isReadonlyArrayEmpty(outcome.findings));
  assertTrue(
    pipe(
      outcome.findings,
      Arr.some(({ rule }) => rule === "type-enum"),
    ),
  );
});

/** @hime5 vpa-commitlint.test.commitlint.ignores-comments */
const ignoresComments = Effect.gen(function* ignoresComments() {
  const outcome = yield* lintMessage(
    { rules: { "body-empty": [RuleConfigSeverity.Error, "always"] } },
    lines("fix: keep the fallback", "", "# Please enter the commit message"),
  );
  assertTrue(Arr.isReadonlyArrayEmpty(outcome.findings));
});

/** @hime5 vpa-commitlint.test.commitlint.names-the-key */
const namesTheKey = Effect.gen(function* namesTheKey() {
  const config = yield* Schema.decodeUnknownEffect(SettingsSchema)({ rules: "none" });
  const error = yield* Effect.flip(lintMessage(config, "feat: add a check\n"));
  assertInclude(error.message, "rules");
});

layer(fixtureLayer)("linting commit messages", (it) => {
  it.effect("accepts a message that follows the rules", () => acceptsAMessage);

  it.effect("rejects a message that breaks a rule and names the rule", () => rejectsAMessage);

  it.effect("ignores the comment lines git adds to the message file", () => ignoresComments);

  it.effect("names the key whose value has the wrong shape", () => namesTheKey);
});
