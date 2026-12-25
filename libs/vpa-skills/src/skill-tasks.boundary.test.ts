import { layer as fixtureLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { assertFalse, assertTrue, deepStrictEqual } from "@effect/vitest/utils";
import { toPosix } from "@r_masseater/quinvaro";
import { installIn } from "@r_masseater/vpa";
import {
  Array as Arr,
  Effect,
  Exit,
  FileSystem,
  Layer,
  Path,
  Record as Rec,
  String as Str,
} from "effect";
import type { Scope } from "effect";
import { FetchHttpClient } from "effect/http";
import type { HttpClient } from "effect/http";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

import { skills } from "./index.ts";
import { INSTALL_AGENT_SKILLS_START } from "./skill-tasks.test.fixture.ts";

/** @hime5 vpa-skills.test.skill-tasks.grade */
interface Grade {
  readonly passed: boolean;
  readonly output: string;
  readonly linked: readonly string[];
  readonly target: string;
}

/** @hime5 vpa-skills.test.skill-tasks.services */
type Services =
  | ChildProcessSpawner.ChildProcessSpawner
  | FileSystem.FileSystem
  | HttpClient.HttpClient
  | Path.Path
  | Scope.Scope;

/** @hime5 vpa-skills.test.skill-tasks.correct */
const CORRECT = 'export default { skills: { "./docs/agent-skills": { skills: "all" } } };\n';

/** @hime5 vpa-skills.test.skill-tasks.with-commit */
const WITH_COMMIT =
  'export default { skills: { "./docs/agent-skills": { commit: "0123456789abcdef0123456789abcdef01234567", skills: "all" } } };\n';

/** @hime5 vpa-skills.test.skill-tasks.without-prefix */
const WITHOUT_PREFIX = 'export default { skills: { "docs/agent-skills": { skills: "all" } } };\n';

/** @hime5 vpa-skills.test.skill-tasks.layer */
const FIXTURE = Layer.mergeAll(fixtureLayer, FetchHttpClient.layer);

const repositoryOf = (viteConfig: string): Effect.Effect<string, never, Services> =>
  Effect.gen(function* repository() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
    const root = yield* fs.makeTempDirectoryScoped({ prefix: "vpa-skills-" }).pipe(Effect.orDie);
    const files = { ...INSTALL_AGENT_SKILLS_START, "vite.config.ts": viteConfig };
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
    yield* spawner
      .exitCode(ChildProcess.make("git", ["init", "-q"], { cwd: root }))
      .pipe(Effect.orDie);
    return root;
  });

const grade = (viteConfig: string): Effect.Effect<Grade, never, Services> =>
  Effect.gen(function* graded() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const root = yield* repositoryOf(viteConfig);
    const exit = yield* Effect.exit(installIn(root));
    const directory = path.join(root, ".agents", "skills");
    const linked = yield* fs
      .readDirectory(directory)
      .pipe(Effect.orElseSucceed((): string[] => []));
    const home = yield* Effect.orDie(fs.realPath(root));
    const target = yield* fs.realPath(path.join(directory, "release-notes")).pipe(
      Effect.map((real) => toPosix(path.relative(home, real))),
      Effect.orElseSucceed(() => ""),
    );
    return {
      passed: Exit.isSuccess(exit),
      output: Exit.match(exit, { onSuccess: () => "", onFailure: String }),
      linked: Arr.sort(linked, Str.Order),
      target,
    };
  });

/** @hime5 vpa-skills.test.skill-tasks.links-folder */
const linksFolder = Effect.gen(function* linksFolder() {
  deepStrictEqual(skills().key, "skills");
  const graded = yield* grade(CORRECT);
  assertTrue(graded.passed, graded.output);
  deepStrictEqual(graded.linked, ["release-notes"]);
  deepStrictEqual(graded.target, "docs/agent-skills/release-notes");
});

/** @hime5 vpa-skills.test.skill-tasks.rejects-wrong-keys */
const rejectsWrongKeys = Effect.gen(function* rejectsWrongKeys() {
  const withCommit = yield* grade(WITH_COMMIT);
  const withoutPrefix = yield* grade(WITHOUT_PREFIX);
  assertFalse(withCommit.passed);
  assertTrue(Str.includes("takes no commit")(withCommit.output), withCommit.output);
  deepStrictEqual(withCommit.linked, []);
  assertFalse(withoutPrefix.passed);
  assertTrue(Str.includes("needs a commit")(withoutPrefix.output), withoutPrefix.output);
  deepStrictEqual(withoutPrefix.linked, []);
});

layer(FIXTURE)("skill task: install-agent-skills", (it) => {
  it.effect("links the skills of a folder of the repository", () => Effect.scoped(linksFolder));

  it.effect("fails on a commit for a folder or a folder without ./", () =>
    Effect.scoped(rejectsWrongKeys),
  );
});
