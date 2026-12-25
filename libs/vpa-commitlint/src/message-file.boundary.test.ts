import { layer as fixtureLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { deepStrictEqual, strictEqual } from "@effect/vitest/utils";
import { run } from "@r_masseater/node-repo/process";
import {
  Array as Arr,
  ConfigProvider,
  Effect,
  FileSystem,
  Path,
  Record as Rec,
  String as Str,
  pipe,
} from "effect";
import type { Scope } from "effect";
import type { ChildProcessSpawner } from "effect/process";

import { readMessageFile } from "./message-file.ts";

/** @hime5 vpa-commitlint.test.message-file.services */
type Services =
  | ChildProcessSpawner.ChildProcessSpawner
  | FileSystem.FileSystem
  | Path.Path
  | Scope.Scope;

/** @hime5 vpa-commitlint.test.message-file.files */
type Files = Readonly<Record<string, string>>;

/** @hime5 vpa-commitlint.test.message-file.way */
interface Way {
  readonly args: readonly string[];
  readonly comment?: string;
}

/** @hime5 vpa-commitlint.test.message-file.executable */
const EXECUTABLE = 0o755;

/** @hime5 vpa-commitlint.test.message-file.mark */
const MARK = ">";

/** @hime5 vpa-commitlint.test.message-file.scripts */
const SCRIPTS: Files = {
  ".git/hooks/commit-msg":
    "#!/bin/sh\ncp \"$1\" .git/recorded\nenv | grep '^GIT_' > .git/variables\n",
  ".git/editor": '#!/bin/sh\ncat .git/given "$1" > .git/edited\ncp .git/edited "$1"\n',
};

/** @hime5 vpa-commitlint.test.message-file.texts */
const TEXTS: readonly string[] = [
  "feat: add a check",
  "feat: add a check  \n\n\n\nA body.  \n",
  "\n\nfeat: add a check\r\n\r\nA body.\r\n",
  "# feat: add a check\n\nno type\n",
  "feat: add a check\n\n# What it does\n#1 is fixed\n; and more\n",
  "\uFEFFfeat: add a check\n",
  "# only a note\n",
  "\n",
];

const git = (cwd: string, ...args: readonly string[]): Effect.Effect<string, never, Services> =>
  run("git", args, { cwd }).pipe(Effect.orDie);

const write = (root: string, file: string, text: string): Effect.Effect<void, never, Services> =>
  Effect.gen(function* writeOne() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const target = path.join(root, file);
    yield* fs.makeDirectory(path.dirname(target), { recursive: true });
    yield* fs.writeFileString(target, text);
    yield* fs.chmod(target, EXECUTABLE);
  }).pipe(Effect.orDie);

/** @hime5 vpa-commitlint.test.message-file.repository */
const repository = Effect.gen(function* setUp() {
  const fs = yield* FileSystem.FileSystem;
  const root = yield* fs.makeTempDirectoryScoped({ prefix: "vpa-commitlint-" });
  yield* git(root, "init", "-q");
  yield* Effect.forEach(Rec.toEntries(SCRIPTS), ([file, text]) => write(root, file, text), {
    concurrency: 1,
  });
  return root;
}).pipe(Effect.orDie);

const recordedVariables = (root: string): Effect.Effect<Files, never, Services> =>
  FileSystem.FileSystem.pipe(
    Effect.flatMap((fs) => fs.readFileString(`${root}/.git/variables`)),
    Effect.orDie,
    Effect.map(Str.split("\n")),
    Effect.map(
      Arr.map((line) => {
        const [name, ...value] = Str.split(line, "=");
        return [name, Arr.join(value, "=")] as const;
      }),
    ),
    Effect.map(Rec.fromEntries),
  );

const storedMessage = (root: string, { args }: Way): Effect.Effect<string, never, Services> =>
  run("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "commit", ...args], {
    cwd: root,
    env: { GIT_EDITOR: `${root}/.git/editor` },
  }).pipe(
    Effect.andThen(run("git", ["log", "-1", `--format=${MARK}%B`], { cwd: root })),
    Effect.map(Str.slice(MARK.length)),
    Effect.orElseSucceed(() => ""),
  );

const comparedBy =
  (root: string, way: Way) =>
  (text: string): Effect.Effect<readonly [string, string], never, Services> =>
    Effect.gen(function* compared() {
      yield* write(root, ".git/given", text);
      const stored = yield* storedMessage(root, way);
      const variables = yield* recordedVariables(root);
      const found = yield* readMessageFile(root, `${root}/.git/recorded`).pipe(
        Effect.provideService(
          ConfigProvider.ConfigProvider,
          ConfigProvider.fromEnvRecord(variables),
        ),
        Effect.orDie,
      );
      return [stored, Str.replace(/\n+$/u, "")(found)];
    });

const readsWhatGitStores = (way: Way): Effect.Effect<void, never, Services> =>
  Effect.gen(function* reads() {
    const root = yield* repository;
    yield* git(root, "config", "core.commentChar", way.comment ?? "#");
    yield* write(root, "no-type.txt", "no type\n");
    yield* git(root, "add", "no-type.txt");
    const pairs = yield* Effect.forEach(TEXTS, comparedBy(root, way), { concurrency: 1 });
    deepStrictEqual(
      pipe(
        pairs,
        Arr.map(([, found]) => found),
      ),
      pipe(
        pairs,
        Arr.map(([stored]) => stored),
      ),
    );
  });

/** @hime5 vpa-commitlint.test.message-file.fails-with-git */
const failsWithGit = Effect.gen(function* damaged() {
  const root = yield* repository;
  yield* write(root, ".git/given", "feat: add a check\n");
  yield* write(root, ".git/config", "[damaged\n");
  const { message } = yield* readMessageFile(root, `${root}/.git/given`).pipe(
    Effect.provideService(
      ConfigProvider.ConfigProvider,
      ConfigProvider.fromEnvRecord({ GIT_INDEX_FILE: ".git/index" }),
    ),
    Effect.flip,
  );
  strictEqual(message, "git stripspace failed with exit code 128");
});

layer(fixtureLayer)("reading the message that git will store", (it) => {
  it.effect("reads a message given on the command line", () =>
    readsWhatGitStores({ args: ["-q", "--allow-empty", "-F", ".git/given"] }),
  );

  it.effect("reads a message written in an editor", () =>
    readsWhatGitStores({ args: ["-q", "--allow-empty"] }),
  );

  it.effect("reads a message written above the changes in an editor", () =>
    readsWhatGitStores({ args: ["-q", "--allow-empty", "-v"] }),
  );

  it.effect("reads a message whose comments begin with another character", () =>
    readsWhatGitStores({ args: ["-q", "--allow-empty", "-v"], comment: ";" }),
  );

  it.effect("fails when git cannot take the comments out", () => failsWithGit);
});
