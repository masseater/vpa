import { RuleConfigSeverity } from "@commitlint/types";
import { layer as fixtureLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { assertInclude, deepStrictEqual, strictEqual } from "@effect/vitest/utils";
import type { checksFailed } from "@r_masseater/vpa";
import { Array as Arr, Effect, FileSystem, Path, Schema, pipe } from "effect";

import { lintCommitMessages } from "./commitlint.ts";
import { SettingsSchema } from "./settings.ts";
import type { Settings } from "./settings.ts";

type VpaError = ReturnType<typeof checksFailed>;

/** @hime5 vpa-commitlint.test.commitlint.types */
const TYPES = {
  rules: {
    "type-empty": [RuleConfigSeverity.Error, "never"],
    "type-enum": [RuleConfigSeverity.Error, "always", ["feat", "fix"]],
  },
} as const;

/** @hime5 vpa-commitlint.test.commitlint.rules */
const RULES = 2;

/** @hime5 vpa-commitlint.test.commitlint.other-rules */
const OTHER_RULES = '{ "rules": { "type-enum": [0], "subject-empty": [2, "always"] } }\n';

/** @hime5 vpa-commitlint.test.commitlint.repository */
const repository = Effect.gen(function* setUp() {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const top = yield* fs.makeTempDirectoryScoped({ prefix: "vpa-commitlint-" });
  const root = path.join(top, "repository");
  yield* fs.makeDirectory(root);
  yield* fs.writeFileString(path.join(top, ".commitlintrc.json"), OTHER_RULES);
  yield* fs.writeFileString(path.join(root, ".commitlintrc.json"), OTHER_RULES);
  yield* fs.writeFileString(path.join(root, "package.json"), "{}\n");
  return root;
}).pipe(Effect.orDie);

const rulesBrokenIn = (
  config: Settings,
  root: string,
  messages: readonly string[],
): Effect.Effect<readonly string[], VpaError> =>
  lintCommitMessages(
    config,
    root,
    pipe(
      messages,
      Arr.map((message, index) => ({ source: String(index), message })),
    ),
  ).pipe(
    Effect.map(({ findings }) =>
      pipe(
        findings,
        Arr.map(({ file, rule }) => `${file} ${rule}`),
      ),
    ),
  );

/** @hime5 vpa-commitlint.test.commitlint.names-the-broken-rule */
const namesTheBrokenRule = Effect.gen(function* names() {
  const root = yield* repository;
  const broken = yield* rulesBrokenIn(TYPES, root, ["feat: add a check\n", "chore: tidy\n"]);
  deepStrictEqual(broken, ["1 type-enum"]);
});

/** @hime5 vpa-commitlint.test.commitlint.counts-rules-and-commits */
const countsRulesAndCommits = Effect.gen(function* counts() {
  const root = yield* repository;
  const outcome = yield* lintCommitMessages(TYPES, root, []);
  deepStrictEqual(outcome, { commits: 0, rules: RULES, findings: [] });
});

/** @hime5 vpa-commitlint.test.commitlint.lints-every-line */
const lintsEveryLine = Effect.gen(function* everyLine() {
  const root = yield* repository;
  const messages = ["# feat: add a check\n", "# a note\nfeat: add a check\n"];
  const broken = yield* rulesBrokenIn(TYPES, root, messages);
  deepStrictEqual(broken, ["0 type-empty", "1 type-empty"]);
});

/** @hime5 vpa-commitlint.test.commitlint.reports-a-blank-message */
const reportsABlankMessage = Effect.gen(function* blank() {
  const root = yield* repository;
  const broken = yield* rulesBrokenIn(TYPES, root, ["", "\n"]);
  deepStrictEqual(broken, ["0 message-empty", "1 message-empty"]);
});

/** @hime5 vpa-commitlint.test.commitlint.reads-only-the-key */
const readsOnlyTheKey = Effect.gen(function* onlyTheKey() {
  const root = yield* repository;
  const broken = yield* rulesBrokenIn(TYPES, root, ["chore: tidy\n"]);
  deepStrictEqual(broken, ["0 type-enum"]);
});

/** @hime5 vpa-commitlint.test.commitlint.names-the-key */
const namesTheKey = Effect.gen(function* namesKey() {
  const config = yield* Schema.decodeUnknownEffect(SettingsSchema)({ rules: "none" });
  const root = yield* repository;
  const error = yield* Effect.flip(rulesBrokenIn(config, root, ["feat: add a check\n"]));
  assertInclude(error.message, "rules");
  strictEqual(error.kind, "tool-failed");
});

layer(fixtureLayer)("linting commit messages", (it) => {
  it.effect("names the rule that a message breaks", () => namesTheBrokenRule);

  it.effect("counts the rules that are on and the commits", () => countsRulesAndCommits);

  it.effect("lints lines that begin with #, which git stores too", () => lintsEveryLine);

  it.effect("reports a message without text", () => reportsABlankMessage);

  it.effect("reads no settings outside the key", () => readsOnlyTheKey);

  it.effect("names the key whose value has the wrong shape", () => namesTheKey);
});
