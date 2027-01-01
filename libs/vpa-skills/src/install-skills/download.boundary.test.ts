import { layer as fixtureLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { deepStrictEqual } from "@effect/vitest/utils";
import { run } from "@r_masseater/node-repo/process";
import {
  Array as Arr,
  ConfigProvider,
  Effect,
  FileSystem,
  Path,
  Record as Rec,
  Ref,
  String as Str,
  pipe,
} from "effect";
import type { Layer, Scope } from "effect";
import { HttpClient, HttpClientResponse } from "effect/http";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

import { downloadEntries } from "./download.ts";
import type { TarEntry } from "./skill-files.ts";

/** @hime5 vpa-skills.test.download.fixture-services */
type FixtureServices = Layer.Success<typeof fixtureLayer> | Scope.Scope;

/** @hime5 vpa-skills.test.download.not-found */
const NOT_FOUND = 404;

/** @hime5 vpa-skills.test.download.commit-length */
const COMMIT_LENGTH = 40;

/** @hime5 vpa-skills.test.download.identity */
const IDENTITY = {
  GIT_AUTHOR_NAME: "somebody",
  GIT_AUTHOR_EMAIL: "somebody@example.com",
  GIT_COMMITTER_NAME: "somebody",
  GIT_COMMITTER_EMAIL: "somebody@example.com",
};

const repositoryWith = (
  file: string,
  text: string,
): Effect.Effect<string, never, FixtureServices> =>
  Effect.gen(function* repository() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const directory = yield* fs.makeTempDirectoryScoped({ prefix: "vpa-skills-" });
    yield* fs.writeFileString(path.join(directory, file), text);
    yield* Effect.forEach(
      [
        ["init", "--quiet"],
        ["add", "."],
        ["commit", "--quiet", "--message=first"],
      ],
      (args) =>
        run("git", ["-c", "core.autocrlf=false", ...args], { cwd: directory, env: IDENTITY }),
      { concurrency: 1 },
    );
    return directory;
  }).pipe(Effect.orDie);

/** @hime5 vpa-skills.test.download.login-page */
const loginPage = HttpClient.make((request) =>
  Effect.succeed(HttpClientResponse.fromWeb(request, new Response("<html>Sign in</html>"))),
);

/** @hime5 vpa-skills.test.download.started */
interface Started {
  readonly environment: Readonly<Record<string, string>>;
  readonly prompts: Ref.Ref<readonly unknown[]>;
}

const recorded =
  ({ environment, prompts }: Started) =>
  (
    real: ChildProcessSpawner.ChildProcessSpawner["Service"],
  ): ChildProcessSpawner.ChildProcessSpawner["Service"] =>
    ChildProcessSpawner.make((command) => {
      if (!ChildProcess.isStandardCommand(command)) {
        return real.spawn(command);
      }
      const env = { ...environment, ...command.options.env };
      const inside = ChildProcess.make(command.command, command.args, { ...command.options, env });
      return Ref.update(prompts, Arr.append(env["GIT_TERMINAL_PROMPT"])).pipe(
        Effect.andThen(real.spawn(inside)),
      );
    });

const inHookOf = (
  repository: string,
  upstream: string,
): Effect.Effect<Readonly<Record<string, string>>, never, FixtureServices> =>
  Path.Path.pipe(
    Effect.flatMap((path) => path.toFileUrl(upstream)),
    Effect.orDie,
    Effect.map(({ href }) => ({
      GIT_DIR: `${repository}/.git`,
      GIT_CONFIG_COUNT: "2",
      GIT_CONFIG_KEY_0: `url.${href}.insteadOf`,
      GIT_CONFIG_VALUE_0: "https://github.com/owner/skills.git",
      GIT_CONFIG_KEY_1: "core.autocrlf",
      GIT_CONFIG_VALUE_1: "true",
    })),
  );

const textsIn = (entries: readonly TarEntry[]): Readonly<Record<string, string>> =>
  pipe(
    entries,
    Arr.filter(({ header }) => header.type === "File"),
    Arr.map(({ header, bytes }) => [header.path, new TextDecoder().decode(bytes)] as const),
    Rec.fromEntries,
  );

/** @hime5 vpa-skills.test.download.goes-on-with-git */
const goesOnWithGit = Effect.gen(function* goesOnWithGit() {
  const fs = yield* FileSystem.FileSystem;
  const upstream = yield* repositoryWith("run.sh", "echo one\necho two\n");
  const mine = yield* repositoryWith("own.txt", "mine\n");
  const commit = yield* run("git", ["rev-parse", "HEAD"], { cwd: upstream });
  const environment = yield* inHookOf(mine, upstream);
  const prompts = yield* Ref.make<readonly unknown[]>([]);
  const files = yield* downloadEntries({ repository: "owner/skills", commit }).pipe(
    Effect.provideService(HttpClient.HttpClient, loginPage),
    Effect.updateService(
      ChildProcessSpawner.ChildProcessSpawner,
      recorded({ environment, prompts }),
    ),
    Effect.map(textsIn),
  );
  const isShallow = yield* fs.exists(`${mine}/.git/shallow`);
  const asked = yield* Ref.get(prompts);
  deepStrictEqual(
    { files, isShallow, asked },
    { files: { "run.sh": "echo one\necho two\n" }, isShallow: false, asked: ["0", "0", "0"] },
  );
});

/** @hime5 vpa-skills.test.download.archived */
const archived: Effect.Effect<Uint8Array<ArrayBuffer>, never, FixtureServices> = Effect.gen(
  function* archived() {
    const fs = yield* FileSystem.FileSystem;
    const directory = yield* repositoryWith("notes.md", "notes\n");
    const file = `${directory}/notes.tar.gz`;
    yield* run("git", ["archive", "--prefix=top/", `--output=${file}`, "HEAD"], { cwd: directory });
    const bytes = yield* fs.readFile(file);
    return new Uint8Array(bytes);
  },
).pipe(Effect.orDie);

const notFound = (): Response => new Response("", { status: NOT_FOUND });

/** @hime5 vpa-skills.test.download.environments */
const ENVIRONMENTS: readonly Readonly<Record<string, string>>[] = [
  { GITHUB_TOKEN: "secret", GH_TOKEN: "other" },
  { GITHUB_TOKEN: "", GH_TOKEN: "secret" },
];

const signsInFrom = Effect.fn(function* signsIn(environment: Readonly<Record<string, string>>) {
  const bytes = yield* archived;
  const commit = Str.repeat(COMMIT_LENGTH)("a");
  const tarball = `https://api.github.com/repos/owner/skills/tarball/${commit}`;
  const answers: Readonly<Record<string, () => Response>> = {
    [`${tarball} Bearer secret`]: () => new Response(bytes),
  };
  const client = HttpClient.make((request) => {
    const asked = `${request.url} ${request.headers["authorization"] ?? "without a token"}`;
    const answer = answers[asked] ?? notFound;
    return Effect.succeed(HttpClientResponse.fromWeb(request, answer()));
  });
  const files = yield* downloadEntries({ repository: "owner/skills", commit }).pipe(
    Effect.provideService(HttpClient.HttpClient, client),
    Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromEnvRecord(environment)),
    Effect.map(textsIn),
  );
  deepStrictEqual(files, { "notes.md": "notes\n" });
});

layer(fixtureLayer)("a commit whose archive cannot be downloaded", (it) => {
  it.effect(
    "comes from Git as it was committed, without a question and without a change to the repository of a running hook",
    () => goesOnWithGit,
  );

  it.effect("comes from the API with the token of GITHUB_TOKEN or GH_TOKEN", () =>
    Effect.forEach(ENVIRONMENTS, signsInFrom, { concurrency: 1 }),
  );
});
