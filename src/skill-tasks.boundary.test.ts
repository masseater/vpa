import { layer as fixtureLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { assertFalse, assertTrue, deepStrictEqual } from "@effect/vitest/utils";
import {
  Array as Arr,
  Effect,
  Exit,
  FileSystem,
  Layer,
  Path,
  Predicate,
  Record as Rec,
  Ref,
  Sink,
  Stdio,
  Stream,
  String as Str,
  pipe,
} from "effect";
import type { Scope } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

import type { CommandServices } from "#/command.ts";

import {
  APP_WITH_VITEST,
  CONFIGURE_CHECKS_START,
  INSTALL_AGENT_SKILLS_START,
  WIRE_GIT_HOOKS_START,
} from "./skill-tasks.test.fixture.ts";
import type { Files } from "./skill-tasks.test.fixture.ts";
import { runVpa } from "./vpa.ts";

/** @hime5 vite-plus-adopt.test.skill-tasks.ran */
interface Ran {
  readonly passed: boolean;
  readonly output: string;
}

/** @hime5 vite-plus-adopt.test.skill-tasks.checks-solution */
interface ChecksSolution {
  readonly viteConfig: string;
  readonly deleted: readonly string[];
}

/** @hime5 vite-plus-adopt.test.skill-tasks.checks-grade */
interface ChecksGrade {
  readonly cleanRun: Ran;
  readonly catchesVitestInApp: boolean;
  readonly catchesUntypedCommit: boolean;
}

/** @hime5 vite-plus-adopt.test.skill-tasks.hooks-solution */
interface HooksSolution {
  readonly viteConfig: string;
  readonly prepare: string;
}

/** @hime5 vite-plus-adopt.test.skill-tasks.hooks-grade */
interface HooksGrade {
  readonly prepared: boolean;
  readonly commitMsg: string;
  readonly preCommit: string;
  readonly untracked: readonly string[];
}

/** @hime5 vite-plus-adopt.test.skill-tasks.skills-grade */
interface SkillsGrade {
  readonly prepare: Ran;
  readonly linked: readonly string[];
  readonly target: string;
}

/** @hime5 vite-plus-adopt.test.skill-tasks.fixture-services */
type FixtureServices = CommandServices | Scope.Scope;

/** @hime5 vite-plus-adopt.test.skill-tasks.author */
const AUTHOR = ["-c", "user.name=vite-plus-adopt", "-c", "user.email=vite-plus-adopt@example.com"];

/** @hime5 vite-plus-adopt.test.skill-tasks.checks-config */
const CHECKS_CONFIG = Arr.join(
  [
    "export default {",
    '  commitlint: { rules: { "type-empty": [2, "never"] } },',
    "  textlint: { rules: {} },",
    "  dependencyRules: {",
    '    banned: { "Import tests from vite-plus/test": ["vitest", "@vitest/*"] },',
    "    allowed: {",
    '      "The legacy suite still runs on vitest": {',
    '        workspaces: ["libs/legacy"],',
    '        dependencies: ["vitest"],',
    '        fields: ["devDependencies"],',
    "      },",
    "    },",
    "  },",
    "};",
    "",
  ],
  "\n",
);

/** @hime5 vite-plus-adopt.test.skill-tasks.checks-config-without-allowed */
const CHECKS_CONFIG_WITHOUT_ALLOWED = Arr.join(
  [
    "export default {",
    '  commitlint: { rules: { "type-empty": [2, "never"] } },',
    "  textlint: { rules: {} },",
    '  dependencyRules: { banned: { "Import tests from vite-plus/test": ["vitest"] } },',
    "};",
    "",
  ],
  "\n",
);

/** @hime5 vite-plus-adopt.test.skill-tasks.old-configs */
const OLD_CONFIGS: readonly string[] = [".textlintrc.json", "commitlint.config.mjs"];

/** @hime5 vite-plus-adopt.test.skill-tasks.checks-correct */
const CHECKS_CORRECT: ChecksSolution = { viteConfig: CHECKS_CONFIG, deleted: OLD_CONFIGS };

/** @hime5 vite-plus-adopt.test.skill-tasks.checks-keeps-old-configs */
const CHECKS_KEEPS_OLD_CONFIGS: ChecksSolution = { viteConfig: CHECKS_CONFIG, deleted: [] };

/** @hime5 vite-plus-adopt.test.skill-tasks.checks-no-exception */
const CHECKS_NO_EXCEPTION: ChecksSolution = {
  viteConfig: CHECKS_CONFIG_WITHOUT_ALLOWED,
  deleted: OLD_CONFIGS,
};

/** @hime5 vite-plus-adopt.test.skill-tasks.hooks-config */
const HOOKS_CONFIG = Arr.join(
  [
    "export default {",
    "  gitHooks: {",
    '    "pre-commit": ["vpa --staged"],',
    '    "commit-msg": [\'vpa --commit-msg "$1"\'],',
    "  },",
    "};",
    "",
  ],
  "\n",
);

/** @hime5 vite-plus-adopt.test.skill-tasks.hooks-correct */
const HOOKS_CORRECT: HooksSolution = {
  viteConfig: HOOKS_CONFIG,
  prepare: "vp config && vpa --prepare",
};

/** @hime5 vite-plus-adopt.test.skill-tasks.hooks-prepare-first */
const HOOKS_PREPARE_FIRST: HooksSolution = {
  viteConfig: HOOKS_CONFIG,
  prepare: "vpa --prepare && vp config",
};

/** @hime5 vite-plus-adopt.test.skill-tasks.skills-correct */
const SKILLS_CORRECT = 'export default { skills: { "./docs/agent-skills": { skills: "all" } } };\n';

/** @hime5 vite-plus-adopt.test.skill-tasks.skills-with-commit */
const SKILLS_WITH_COMMIT =
  'export default { skills: { "./docs/agent-skills": { commit: "0123456789abcdef0123456789abcdef01234567", skills: "all" } } };\n';

/** @hime5 vite-plus-adopt.test.skill-tasks.skills-without-prefix */
const SKILLS_WITHOUT_PREFIX =
  'export default { skills: { "docs/agent-skills": { skills: "all" } } };\n';

/** @hime5 vite-plus-adopt.test.skill-tasks.hooks-directory */
const HOOKS_DIRECTORY = ".vite-hooks";

const writeFiles = (
  root: string,
  files: Files,
): Effect.Effect<void, never, FileSystem.FileSystem | Path.Path> =>
  Effect.gen(function* write() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    yield* Effect.forEach(
      Rec.toEntries(files),
      ([file, source]) => {
        const target = path.join(root, file);
        return fs
          .makeDirectory(path.dirname(target), { recursive: true })
          .pipe(Effect.andThen(fs.writeFileString(target, source)));
      },
      { concurrency: 1, discard: true },
    ).pipe(Effect.orDie);
  });

const git = (
  root: string,
  args: readonly string[],
): Effect.Effect<string, never, ChildProcessSpawner.ChildProcessSpawner> =>
  ChildProcessSpawner.ChildProcessSpawner.pipe(
    Effect.flatMap((spawner) => spawner.string(ChildProcess.make("git", args, { cwd: root }))),
    Effect.orDie,
  );

const commitAll = (
  root: string,
  message: string,
): Effect.Effect<void, never, ChildProcessSpawner.ChildProcessSpawner> =>
  Effect.gen(function* commit() {
    yield* git(root, ["add", "-A"]);
    yield* git(root, [...AUTHOR, "commit", "-q", "--allow-empty", "-m", message]);
  });

const repositoryOf = (files: Files): Effect.Effect<string, never, FixtureServices> =>
  Effect.gen(function* repository() {
    const fs = yield* FileSystem.FileSystem;
    const root = yield* fs
      .makeTempDirectoryScoped({ prefix: "vpa-skill-task-" })
      .pipe(Effect.orDie);
    yield* writeFiles(root, files);
    yield* git(root, ["init", "-q"]);
    yield* commitAll(root, "feat: start");
    return root;
  });

const run = (root: string, args: readonly string[]): Effect.Effect<Ran, never, CommandServices> =>
  Effect.gen(function* capture() {
    const written = yield* Ref.make<readonly (string | Uint8Array)[]>([]);
    const stdout = Sink.collect<string | Uint8Array>().pipe(
      Sink.mapEffect((chunks) => Ref.set(written, chunks)),
    );
    const stdio = Stdio.layerTest({
      stdout: () => stdout,
      stdin: Stream.make(new TextEncoder().encode("")),
    });
    const context = yield* Layer.build(stdio);
    const exit = yield* Effect.exit(runVpa(root, args).pipe(Effect.provideContext(context)));
    const chunks = yield* Ref.get(written);
    const printed = pipe(chunks, Arr.filter(Predicate.isString), Arr.join(""));
    const failure = Exit.match(exit, { onSuccess: () => "", onFailure: String });
    return { passed: Exit.isSuccess(exit), output: `${printed}${failure}` };
  }).pipe(Effect.scoped);

const applyChecks =
  (solution: ChecksSolution) =>
  (root: string): Effect.Effect<void, never, FileSystem.FileSystem | Path.Path> =>
    Effect.gen(function* apply() {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      yield* writeFiles(root, { "vite.config.ts": solution.viteConfig });
      yield* Effect.forEach(solution.deleted, (file) => fs.remove(path.join(root, file)), {
        concurrency: 1,
        discard: true,
      }).pipe(Effect.orDie);
    });

const checksRepository = (
  solution: ChecksSolution,
): Effect.Effect<string, never, FixtureServices> =>
  repositoryOf(CONFIGURE_CHECKS_START).pipe(
    Effect.tap(applyChecks(solution)),
    Effect.tap((root) => commitAll(root, "chore: move the checks into vite.config.ts")),
  );

const gradeChecks = (
  solution: ChecksSolution,
): Effect.Effect<ChecksGrade, never, FixtureServices> =>
  Effect.gen(function* grade() {
    const clean = yield* checksRepository(solution);
    const cleanRun = yield* run(clean, []);
    const banned = yield* checksRepository(solution);
    yield* writeFiles(banned, APP_WITH_VITEST);
    const bannedRun = yield* run(banned, []);
    const untyped = yield* checksRepository(solution);
    yield* commitAll(untyped, "no type");
    const untypedRun = yield* run(untyped, []);
    return {
      cleanRun,
      catchesVitestInApp:
        !bannedRun.passed && Str.includes("dependencies.vitest is banned")(bannedRun.output),
      catchesUntypedCommit: !untypedRun.passed && Str.includes("type-empty")(untypedRun.output),
    };
  });

const prepareStep =
  (root: string) =>
  (command: string): Effect.Effect<boolean, never, CommandServices> =>
    Effect.gen(function* step() {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      if (command === "vp config") {
        yield* fs
          .makeDirectory(path.join(root, HOOKS_DIRECTORY, "_"), { recursive: true })
          .pipe(Effect.orDie);
        return true;
      }
      if (command === "vpa --prepare") {
        const ran = yield* run(root, ["--prepare"]);
        return ran.passed;
      }
      return false;
    });

const readOrEmpty = (file: string): Effect.Effect<string, never, FileSystem.FileSystem> =>
  FileSystem.FileSystem.pipe(
    Effect.flatMap((fs) => fs.readFileString(file)),
    Effect.orElseSucceed(() => ""),
  );

const gradeHooks = (solution: HooksSolution): Effect.Effect<HooksGrade, never, FixtureServices> =>
  Effect.gen(function* grade() {
    const path = yield* Path.Path;
    const root = yield* repositoryOf({
      ...WIRE_GIT_HOOKS_START,
      "vite.config.ts": solution.viteConfig,
    });
    const steps = yield* Effect.forEach(Str.split(solution.prepare, " && "), prepareStep(root), {
      concurrency: 1,
    });
    const status = yield* git(root, ["status", "--porcelain", "--untracked-files=all"]);
    return {
      prepared: pipe(steps, Arr.every(Boolean)),
      commitMsg: yield* readOrEmpty(path.join(root, HOOKS_DIRECTORY, "commit-msg")),
      preCommit: yield* readOrEmpty(path.join(root, HOOKS_DIRECTORY, "pre-commit")),
      untracked: pipe(Str.split(status, "\n"), Arr.filter(Str.includes(HOOKS_DIRECTORY))),
    };
  });

const gradeSkills = (viteConfig: string): Effect.Effect<SkillsGrade, never, FixtureServices> =>
  Effect.gen(function* grade() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const root = yield* repositoryOf({
      ...INSTALL_AGENT_SKILLS_START,
      "vite.config.ts": viteConfig,
    });
    const prepare = yield* run(root, ["--prepare"]);
    const skills = path.join(root, ".agents", "skills");
    const linked = yield* fs.readDirectory(skills).pipe(Effect.orElseSucceed((): string[] => []));
    const target = yield* fs.realPath(path.join(skills, "release-notes")).pipe(
      Effect.map((real) => path.relative(root, real)),
      Effect.orElseSucceed(() => ""),
    );
    return { prepare, linked: Arr.sort(linked, Str.Order), target };
  });

/** @hime5 vite-plus-adopt.test.skill-tasks.configure-checks-correct */
const configureChecksCorrect = Effect.gen(function* configureChecksCorrect() {
  const grade = yield* gradeChecks(CHECKS_CORRECT);
  assertTrue(grade.cleanRun.passed, grade.cleanRun.output);
  assertTrue(grade.catchesVitestInApp);
  assertTrue(grade.catchesUntypedCommit);
});

/** @hime5 vite-plus-adopt.test.skill-tasks.configure-checks-keeps-old-configs */
const configureChecksKeepsOldConfigs = Effect.gen(function* configureChecksKeepsOldConfigs() {
  const grade = yield* gradeChecks(CHECKS_KEEPS_OLD_CONFIGS);
  assertFalse(grade.cleanRun.passed);
  assertTrue(Str.includes("config-outside-vite-config")(grade.cleanRun.output));
});

/** @hime5 vite-plus-adopt.test.skill-tasks.configure-checks-no-exception */
const configureChecksNoException = Effect.gen(function* configureChecksNoException() {
  const grade = yield* gradeChecks(CHECKS_NO_EXCEPTION);
  assertFalse(grade.cleanRun.passed);
  assertTrue(Str.includes("libs/legacy/package.json")(grade.cleanRun.output));
});

/** @hime5 vite-plus-adopt.test.skill-tasks.wire-git-hooks-correct */
const wireGitHooksCorrect = Effect.gen(function* wireGitHooksCorrect() {
  const grade = yield* gradeHooks(HOOKS_CORRECT);
  assertTrue(grade.prepared);
  deepStrictEqual(Str.trim(grade.commitMsg), 'vpa --commit-msg "$1"');
  deepStrictEqual(Str.trim(grade.preCommit), "vpa --staged");
  deepStrictEqual(grade.untracked, []);
});

/** @hime5 vite-plus-adopt.test.skill-tasks.wire-git-hooks-prepare-first */
const wireGitHooksPrepareFirst = Effect.gen(function* wireGitHooksPrepareFirst() {
  const grade = yield* gradeHooks(HOOKS_PREPARE_FIRST);
  assertTrue(grade.prepared);
  deepStrictEqual(grade.commitMsg, "");
  deepStrictEqual(grade.preCommit, "");
});

/** @hime5 vite-plus-adopt.test.skill-tasks.install-agent-skills-correct */
const installAgentSkillsCorrect = Effect.gen(function* installAgentSkillsCorrect() {
  const grade = yield* gradeSkills(SKILLS_CORRECT);
  assertTrue(grade.prepare.passed, grade.prepare.output);
  deepStrictEqual(grade.linked, ["release-notes"]);
  deepStrictEqual(grade.target, "docs/agent-skills/release-notes");
});

/** @hime5 vite-plus-adopt.test.skill-tasks.install-agent-skills-wrong-keys */
const installAgentSkillsWrongKeys = Effect.gen(function* installAgentSkillsWrongKeys() {
  const withCommit = yield* gradeSkills(SKILLS_WITH_COMMIT);
  const withoutPrefix = yield* gradeSkills(SKILLS_WITHOUT_PREFIX);
  assertFalse(withCommit.prepare.passed);
  assertTrue(Str.includes("takes no commit")(withCommit.prepare.output));
  deepStrictEqual(withCommit.linked, []);
  assertFalse(withoutPrefix.prepare.passed);
  assertTrue(Str.includes("needs a commit")(withoutPrefix.prepare.output));
  deepStrictEqual(withoutPrefix.linked, []);
});

layer(fixtureLayer)("skill task: configure-checks", (it) => {
  it.effect(
    "passes with every setting in vite.config.ts and catches what it should",
    () => configureChecksCorrect,
  );

  it.effect("fails when the old config files stay", () => configureChecksKeepsOldConfigs);

  it.effect(
    "fails when the ban has no exception for the legacy workspace",
    () => configureChecksNoException,
  );
});

layer(fixtureLayer)("skill task: wire-git-hooks", (it) => {
  it.effect("writes the hooks when vp config runs first", () => wireGitHooksCorrect);

  it.effect(
    "writes no hook when vpa --prepare runs before vp config",
    () => wireGitHooksPrepareFirst,
  );
});

layer(fixtureLayer)("skill task: install-agent-skills", (it) => {
  it.effect("links the skills of a folder of the repository", () => installAgentSkillsCorrect);

  it.effect(
    "fails on a commit for a folder or a folder without ./",
    () => installAgentSkillsWrongKeys,
  );
});
