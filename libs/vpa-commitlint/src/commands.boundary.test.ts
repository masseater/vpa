import { RuleConfigSeverity } from "@commitlint/types";
import { layer as fixtureLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { deepStrictEqual } from "@effect/vitest/utils";
import { run } from "@r_masseater/node-repo/process";
import type { mergeOutcomes } from "@r_masseater/vpa";
import { Array as Arr, ConfigProvider, Effect, FileSystem, pipe } from "effect";
import type { Path, Scope } from "effect";
import type { ChildProcessSpawner } from "effect/process";

import { COMMANDS, commitlintCheck } from "./commands.ts";

type Run = typeof commitlintCheck;

type Outcome = ReturnType<typeof mergeOutcomes>;

/** @hime5 vpa-commitlint.test.commands.services */
type Services =
  | ChildProcessSpawner.ChildProcessSpawner
  | FileSystem.FileSystem
  | Path.Path
  | Scope.Scope;

/** @hime5 vpa-commitlint.test.commands.settings */
const SETTINGS = { rules: { "type-empty": [RuleConfigSeverity.Error, "never"] } } as const;

const git = (cwd: string, ...args: readonly string[]): Effect.Effect<string, never, Services> =>
  run("git", ["-c", "user.name=test", "-c", "user.email=test@example.com", ...args], {
    cwd,
  }).pipe(Effect.orDie);

const repositoryWith = (message: string): Effect.Effect<string, never, Services> =>
  Effect.gen(function* setUp() {
    const fs = yield* FileSystem.FileSystem;
    const root = yield* fs.makeTempDirectoryScoped({ prefix: "vpa-commitlint-" });
    yield* fs.writeFileString(`${root}/package.json`, "{}\n");
    yield* fs.writeFileString(`${root}/message`, message);
    yield* git(root, "init", "-q");
    return root;
  }).pipe(Effect.orDie);

const ran = (
  command: Run,
  root: string,
  ...given: readonly string[]
): Effect.Effect<string, never, Services> =>
  command({ key: "commitlint", root, configFiles: [], settings: SETTINGS, arguments: given }).pipe(
    Effect.map(({ findings }: Outcome) =>
      pipe(
        findings,
        Arr.map(({ file, rule }) => `${file}: ${rule}`),
        Arr.join(", "),
      ),
    ),
    Effect.match({ onFailure: ({ message }) => message, onSuccess: (rules) => rules }),
    Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromEnvRecord({})),
  );

/** @hime5 vpa-commitlint.test.commands.lints-what-it-is-given */
const lintsWhatItIsGiven = Effect.gen(function* lints() {
  const root = yield* repositoryWith("# feat: one\n");
  yield* git(root, "commit", "-q", "--allow-empty", "-m", "feat: one");
  yield* git(root, "commit", "-q", "--allow-empty", "-m", "no type");
  const newest = yield* git(root, "log", "-1", "--format=%h");
  const rules = yield* Effect.all(
    [
      ran(commitlintCheck, root),
      ran(COMMANDS.file.run, root, `${root}/message`),
      ran(COMMANDS.message.run, root, "no type"),
      ran(COMMANDS.message.run, root, "feat: one"),
    ],
    { concurrency: 1 },
  );
  deepStrictEqual(rules, [
    `${newest} no type: type-empty`,
    `${root}/message: type-empty`,
    "message: type-empty",
    "",
  ]);
});

layer(fixtureLayer)("the commands of vpa-commitlint", (it) => {
  it.effect("lint the new commits, a file and a message", () => lintsWhatItIsGiven);
});
