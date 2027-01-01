import { layer as platformLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { deepStrictEqual } from "@effect/vitest/utils";
import { run } from "@r_masseater/node-repo/process";
import { toJson } from "@r_masseater/quinvaro";
import { checkTool } from "@r_masseater/vpa/run";
import {
  Array as Arr,
  Effect,
  FileSystem,
  Path,
  Record as Rec,
  String as Str,
  Struct,
  pipe,
} from "effect";
import type { Scope } from "effect";
import type { ChildProcessSpawner } from "effect/process";

import { bannedFiles } from "./banned-files.ts";

/** @hime5 vpa-presets.test.banned-files.package */
const PACKAGE = new URL("../", import.meta.url);

/** @hime5 vpa-presets.test.banned-files.services */
type FixtureServices =
  | ChildProcessSpawner.ChildProcessSpawner
  | FileSystem.FileSystem
  | Path.Path
  | Scope.Scope;

const configText = (settings: object): string => `export default ${toJson(settings)};\n`;

const repositoryWith = (
  files: Readonly<Record<string, string>>,
): Effect.Effect<string, never, FixtureServices> =>
  Effect.gen(function* repository() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const root = yield* fs.makeTempDirectoryScoped({ prefix: "vpa-presets-" });
    const own = yield* path.fromFileUrl(PACKAGE);
    yield* fs.symlink(path.join(own, "node_modules"), path.join(root, "node_modules"));
    yield* Effect.forEach(
      Rec.toEntries({ ".gitignore": "node_modules\nignored/\n", ...files }),
      ([file, text]) => {
        const target = path.join(root, file);
        return fs
          .makeDirectory(path.dirname(target), { recursive: true })
          .pipe(Effect.andThen(fs.writeFileString(target, text)));
      },
      { concurrency: 1 },
    );
    yield* run("git", ["init", "-q"], { cwd: root });
    yield* run("git", ["add", "-A"], { cwd: root });
    return root;
  }).pipe(Effect.orDie);

/** @hime5 vpa-presets.test.banned-files.lint */
const LINT = {
  preset: "vp-lint",
  reason: "lint は vp lint だけで行う",
  files: ["**/.eslintrc*", "**/eslint.config.*"],
  excludeFiles: ["**/upstream/**"],
};

/** @hime5 vpa-presets.test.banned-files.settings */
const BANNED = [
  LINT,
  { preset: "podman", reason: "podman で動かす", files: ["images/*"], excludeFiles: [] },
  { ...LINT, files: ["**/.eslintrc*"] },
];

/** @hime5 vpa-presets.test.banned-files.deleted */
const DELETED = "libs/a/deleted/.eslintrc";

/** @hime5 vpa-presets.test.banned-files.dead-link */
const DEAD_LINK = ".eslintrc.cjs";

/** @hime5 vpa-presets.test.banned-files.files */
const FILES = {
  "vite.config.ts": configText({ bannedFiles: BANNED }),
  "libs/a/.eslintrc.json": "{}\n",
  "libs/a/eslint.config.js": "\n",
  [DELETED]: "{}\n",
  "fixtures/upstream/.eslintrc": "{}\n",
  "ignored/.eslintrc": "{}\n",
  "images/a": "\n",
  "images/below/a": "\n",
};

const messageFor = (reason: string): string =>
  `このファイルは置けない。「${reason}」。例外は作れないので、消すか、名前を変える`;

/** @hime5 vpa-presets.test.banned-files.finds-what-git-lists */
const findsWhatGitLists = Effect.gen(function* finds() {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = yield* repositoryWith(FILES);
  yield* fs.remove(path.join(root, DELETED));
  yield* fs.symlink("nowhere", path.join(root, DEAD_LINK));
  const { findings, rules } = yield* checkTool(bannedFiles(), root);
  const sorted = Arr.sortWith(findings, ({ file }) => file, Str.Order);
  const byLint = { rule: "vp-lint", message: messageFor(LINT.reason) };
  deepStrictEqual(sorted, [
    { ...byLint, file: DEAD_LINK },
    { rule: "podman", message: messageFor("podman で動かす"), file: "images/a" },
    { ...byLint, file: "libs/a/.eslintrc.json" },
    { ...byLint, file: "libs/a/eslint.config.js" },
  ]);
  deepStrictEqual(rules, BANNED.length);
});

/** @hime5 vpa-presets.test.banned-files.looks-where-it-is-told */
const looksWhereItIsTold = Effect.gen(function* looks() {
  const root = yield* repositoryWith(FILES);
  const { findings, files } = yield* checkTool(bannedFiles(), root, ["images"]);
  const found = pipe(findings, Arr.map(Struct.get("file")));
  deepStrictEqual(found, ["images/a"]);
  deepStrictEqual(files, ["images/a", "images/below/a"].length);
});

/** @hime5 vpa-presets.test.banned-files.names-a-lost-path */
const namesALostPath = Effect.gen(function* names() {
  const root = yield* repositoryWith(FILES);
  const failure = yield* checkTool(bannedFiles(), root, ["images", "imagse"]).pipe(
    Effect.flip,
    Effect.map(String),
  );
  deepStrictEqual(Str.includes("imagse に当たるファイルが Git の一覧に無い")(failure), true);
  deepStrictEqual(Str.includes("images に")(failure), false);
});

/** @hime5 vpa-presets.test.banned-files.finds-a-given-dead-link */
const findsAGivenDeadLink = Effect.gen(function* finds() {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = yield* repositoryWith(FILES);
  yield* fs.symlink("nowhere", path.join(root, DEAD_LINK));
  const { findings } = yield* checkTool(bannedFiles(), root, [DEAD_LINK]);
  const found = pipe(findings, Arr.map(Struct.get("file")));
  deepStrictEqual(found, [DEAD_LINK]);
});

/** @hime5 vpa-presets.test.banned-files.fails-as-command */
const failsAsCommand = Effect.gen(function* fails() {
  const root = yield* repositoryWith(FILES);
  const { command } = bannedFiles().task;
  const printed = yield* run("sh", ["-c", `${command} images`], { cwd: root }).pipe(
    Effect.flip,
    Effect.map(String),
  );
  deepStrictEqual(Str.includes("images/a")(printed), true);
});

layer(platformLayer)("bannedFiles", (it) => {
  it.effect("finds each banned file that Git lists, once, also a link that leads nowhere", () =>
    findsWhatGitLists.pipe(Effect.scoped),
  );

  it.effect("looks only at the files that it is given", () =>
    looksWhereItIsTold.pipe(Effect.scoped),
  );

  it.effect("names a given path that leads to nothing", () => namesALostPath.pipe(Effect.scoped));

  it.effect("finds a link that leads nowhere when it is given", () =>
    findsAGivenDeadLink.pipe(Effect.scoped),
  );

  it.effect("fails as the command of its task", () => failsAsCommand.pipe(Effect.scoped));
});
