import { layer as fixtureLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { assertTrue, deepStrictEqual } from "@effect/vitest/utils";
import { toJson } from "@r_masseater/quinvaro";
import { installIn } from "@r_masseater/vpa";
import { ConfigProvider, Effect, FileSystem, Path, Stream, String as Str } from "effect";
import type { Layer, Scope } from "effect";
import { Tar } from "effect/encoding";
import { HttpClient, HttpClientResponse } from "effect/http";

import { TOP } from "./archive.test.fixture.ts";
import { skills } from "./index.ts";

/** @hime5 vpa-skills.test.skill-tasks.services */
type FixtureServices = Layer.Success<typeof fixtureLayer> | Scope.Scope;

/** @hime5 vpa-skills.test.skill-tasks.grade */
interface Grade {
  readonly output: string;
  readonly linked: readonly string[];
}

/** @hime5 vpa-skills.test.skill-tasks.commit */
const COMMIT = "0123456789abcdef0123456789abcdef01234567";

/** @hime5 vpa-skills.test.skill-tasks.archive-url */
const ARCHIVE_URL = `https://codeload.github.com/owner/skills/tar.gz/${COMMIT}`;

/** @hime5 vpa-skills.test.skill-tasks.correct */
const CORRECT = { commit: COMMIT, root: "skills", skills: ["release-notes"] };

/** @hime5 vpa-skills.test.skill-tasks.markdown */
const MARKDOWN = "---\nname: release-notes\ndescription: Use for release notes.\n---\n";

const zipped = (tar: Uint8Array<ArrayBuffer>): Promise<ArrayBuffer> => {
  const stream = new Blob([tar]).stream().pipeThrough(new CompressionStream("gzip"));
  return new Response(stream).arrayBuffer();
};

/** @hime5 vpa-skills.test.skill-tasks.archive */
const archive = Stream.succeed(Tar.file(`${TOP}/skills/notes/SKILL.md`, MARKDOWN)).pipe(
  Stream.pipeThroughChannel(Tar.encode()),
  Stream.mkUint8Array,
  Effect.orDie,
  Effect.flatMap((tar) => Effect.promise(() => zipped(tar))),
);

/** @hime5 vpa-skills.test.skill-tasks.github */
const github = archive.pipe(
  Effect.map((bytes) =>
    HttpClient.make((request) => {
      deepStrictEqual(request.url, ARCHIVE_URL);
      return Effect.succeed(HttpClientResponse.fromWeb(request, new Response(bytes)));
    }),
  ),
);

const installedIn = (root: string): Effect.Effect<string, never, FixtureServices> =>
  Effect.gen(function* installed() {
    const path = yield* Path.Path;
    const client = yield* github;
    const variables = ConfigProvider.fromEnvRecord({ XDG_CACHE_HOME: path.join(root, "cache") });
    return yield* installIn(root).pipe(
      Effect.provideService(HttpClient.HttpClient, client),
      Effect.provideService(ConfigProvider.ConfigProvider, variables),
      Effect.match({ onFailure: ({ message }) => message, onSuccess: () => "" }),
    );
  });

const grade = (declared: unknown): Effect.Effect<Grade, never, FixtureServices> =>
  Effect.gen(function* graded() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const root = yield* fs.makeTempDirectoryScoped({ prefix: "vpa-skills-" });
    const config = `export default { skills: ${toJson(declared)} };\n`;
    yield* fs.writeFileString(path.join(root, "vite.config.ts"), config);
    const output = yield* installedIn(root);
    const linked = yield* fs
      .readDirectory(path.join(root, ".agents", "skills"))
      .pipe(Effect.orElseSucceed(() => []));
    return { output, linked };
  }).pipe(Effect.orDie);

const refuses = (declared: unknown, phrase: string): Effect.Effect<void, never, FixtureServices> =>
  Effect.gen(function* refusesTheTry() {
    const { output, linked } = yield* grade(declared);
    assertTrue(Str.startsWith("vpa-skills: ")(output) && Str.includes(phrase)(output), output);
    deepStrictEqual(linked, []);
  });

/** @hime5 vpa-skills.test.skill-tasks.links-the-skill */
const linksTheSkill = Effect.gen(function* linksTheSkill() {
  deepStrictEqual(skills().key, "skills");
  const graded = yield* grade({ "owner/skills": CORRECT });
  deepStrictEqual(graded, { output: "", linked: ["release-notes"] });
});

layer(fixtureLayer)("skill task: install-agent-skills", (it) => {
  it.effect("links the skill of a repository", () => linksTheSkill);

  it.effect("fails on a skill named by its folder", () =>
    refuses(
      { "owner/skills": { ...CORRECT, skills: ["notes"] } },
      "owner/skills@0123456 under skills has no skill named notes. It has: release-notes",
    ),
  );

  it.effect("fails on a branch in place of a commit", () =>
    refuses({ "owner/skills": { ...CORRECT, commit: "main" } }, '["owner/skills"]["commit"]'),
  );

  it.effect("fails on a folder of the repository itself", () =>
    refuses({ "./docs/skills": CORRECT }, '["./docs/skills"]'),
  );
});
