import { layer as fixtureLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { assertTrue, deepStrictEqual } from "@effect/vitest/utils";
import { run } from "@r_masseater/node-repo/process";
import { Array as Arr, Effect, FileSystem, Path, Record as Rec, String as Str } from "effect";
import type { Scope } from "effect";

import type { ToolServices } from "#/define-tool/index.ts";

import { listGitEntries, listGitFiles } from "./git.ts";

/** @hime5 vpa.test.git.fixture-services */
type FixtureServices = Scope.Scope | ToolServices;

/** @hime5 vpa.test.git.identity */
const IDENTITY = ["-c", "user.name=vpa", "-c", "user.email=vpa@example.com"];

/** @hime5 vpa.test.git.text */
const TEXT = "text\n";

/** @hime5 vpa.test.git.undecoded-name */
const UNDECODED_NAME = "bad\uFFFD.md";

const git = (root: string, args: readonly string[]): Effect.Effect<string, never, ToolServices> =>
  run("git", [...IDENTITY, ...args], { cwd: root }).pipe(Effect.orDie);

const write = (
  root: string,
  files: Readonly<Record<string, string>>,
): Effect.Effect<void, never, ToolServices> =>
  Effect.gen(function* writeFiles() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    yield* Effect.forEach(
      Rec.toEntries(files),
      ([file, text]) => {
        const target = path.join(root, file);
        return fs
          .makeDirectory(path.dirname(target), { recursive: true })
          .pipe(Effect.andThen(fs.writeFileString(target, text)));
      },
      { concurrency: 1, discard: true },
    );
  }).pipe(Effect.orDie);

const link = (
  root: string,
  links: Readonly<Record<string, string>>,
): Effect.Effect<void, never, ToolServices> =>
  Effect.gen(function* linkFiles() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    yield* Effect.forEach(
      Rec.toEntries(links),
      ([file, target]) => fs.symlink(target, path.join(root, file)),
      { concurrency: 1, discard: true },
    );
  }).pipe(Effect.orDie);

const remove = (root: string, file: string): Effect.Effect<void, never, ToolServices> =>
  Effect.gen(function* removeFile() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    yield* fs.remove(path.join(root, file));
  }).pipe(Effect.orDie);

const directory = (): Effect.Effect<string, never, FixtureServices> =>
  FileSystem.FileSystem.pipe(
    Effect.flatMap((fs) => fs.makeTempDirectoryScoped({ prefix: "vpa-git-" })),
    Effect.orDie,
  );

const commit = (root: string): Effect.Effect<void, never, ToolServices> =>
  git(root, ["add", "."]).pipe(
    Effect.andThen(git(root, ["commit", "-q", "-m", "all"])),
    Effect.asVoid,
  );

const committed = (
  files: Readonly<Record<string, string>>,
): Effect.Effect<string, never, FixtureServices> =>
  Effect.gen(function* repository() {
    const root = yield* directory();
    yield* git(root, ["init", "-q", "-b", "main"]);
    yield* write(root, files);
    yield* commit(root);
    return root;
  });

const listed = (
  root: string,
): Effect.Effect<readonly string[], Effect.Error<ReturnType<typeof listGitFiles>>, ToolServices> =>
  Effect.map(listGitFiles(root, []), Arr.sortBy(Str.Order));

/** @hime5 vpa.test.git.working-tree */
const workingTree = Effect.gen(function* workingTree() {
  const root = yield* committed({
    ".gitignore": "ignored.md\n",
    "became-directory": TEXT,
    "docs/inner.md": TEXT,
    "edited.md": TEXT,
    "gone.md": TEXT,
    "kept.md": TEXT,
  });
  yield* remove(root, "gone.md");
  yield* remove(root, "became-directory");
  yield* write(root, {
    "became-directory/new.md": TEXT,
    "edited.md": "changed\n",
    "ignored.md": TEXT,
    "new.md": TEXT,
  });
  const files = yield* listed(root);
  deepStrictEqual(files, [
    ".gitignore",
    "became-directory/new.md",
    "docs/inner.md",
    "edited.md",
    "kept.md",
    "new.md",
  ]);
});

/** @hime5 vpa.test.git.links */
const links = Effect.gen(function* links() {
  const root = yield* committed({ "AGENTS.md": TEXT, "docs/a.md": TEXT, "unwatched.md": TEXT });
  yield* link(root, { "CLAUDE.md": "AGENTS.md", "broken.md": "nowhere", linked: "docs" });
  yield* commit(root);
  yield* git(root, ["update-index", "--assume-unchanged", "unwatched.md"]);
  yield* remove(root, "unwatched.md");
  yield* link(root, {
    "new-broken.md": "nowhere",
    "new-link.md": "AGENTS.md",
    "new-linked": "docs",
    "unwatched.md": "docs",
  });
  const files = yield* listed(root);
  deepStrictEqual(files, ["AGENTS.md", "CLAUDE.md", "docs/a.md", "new-link.md"]);
});

const nest = (root: string, folder: string): Effect.Effect<void, never, ToolServices> =>
  Effect.gen(function* repositoryInside() {
    const path = yield* Path.Path;
    const inner = path.join(root, folder);
    yield* write(inner, { "inner.md": TEXT });
    yield* git(inner, ["init", "-q"]);
    yield* commit(inner);
  });

/** @hime5 vpa.test.git.nested */
const nested = Effect.gen(function* nested() {
  const root = yield* committed({ "a.md": TEXT });
  yield* nest(root, "added");
  yield* nest(root, "new");
  yield* git(root, ["add", "added"]);
  const files = yield* listed(root);
  deepStrictEqual(files, ["a.md"]);
});

/** @hime5 vpa.test.git.replaced */
const REPLACED = ["became-file", "became-link", "gone-link", "gone.md"];

/** @hime5 vpa.test.git.kinds */
const kinds = Effect.gen(function* kinds() {
  const root = yield* committed({ "became-link": TEXT, "file.md": TEXT, "gone.md": TEXT });
  yield* link(root, { "became-file": "file.md", "broken-link": "nowhere", "gone-link": "file.md" });
  yield* nest(root, "module");
  yield* commit(root);
  yield* Effect.forEach(REPLACED, (file) => remove(root, file), { concurrency: 1, discard: true });
  yield* write(root, { "became-file": TEXT });
  yield* link(root, { "became-link": "file.md", "new-link": "module" });
  yield* nest(root, "new-module");
  const entries = yield* listGitEntries(root, []).pipe(Effect.orDie);
  deepStrictEqual(
    Rec.fromIterableWith(entries, ({ path, kind }) => [path, kind]),
    {
      "became-file": "file",
      "became-link": "link",
      "broken-link": "link",
      "file.md": "file",
      module: "submodule",
      "new-link": "link",
      "new-module": "submodule",
    },
  );
});

/** @hime5 vpa.test.git.conflict */
const conflict = Effect.gen(function* conflict() {
  const root = yield* committed({ "a.md": "base\n" });
  yield* git(root, ["checkout", "-q", "-b", "other"]);
  yield* write(root, { "a.md": "theirs\n" });
  yield* commit(root);
  yield* git(root, ["checkout", "-q", "main"]);
  yield* write(root, { "a.md": "ours\n" });
  yield* commit(root);
  yield* run("git", [...IDENTITY, "merge", "other"], { cwd: root }).pipe(Effect.flip, Effect.orDie);
  const files = yield* listed(root);
  deepStrictEqual(files, ["a.md"]);
});

/** @hime5 vpa.test.git.outside */
const outside = Effect.gen(function* outside() {
  const root = yield* directory();
  const { message } = yield* Effect.flip(listed(root));
  assertTrue(Str.includes("not a git repository")(message));
});

/** @hime5 vpa.test.git.unreadable-name */
const unreadableName = Effect.gen(function* unreadableName() {
  const root = yield* committed({ "a.md": TEXT });
  yield* run("sh", ["-c", `printf text > "$(printf 'bad\\377.md')"`], { cwd: root });
  yield* git(root, ["add", "."]);
  const { message } = yield* Effect.flip(listed(root));
  yield* run("sh", ["-c", "rm bad*"], { cwd: root });
  const files = yield* listed(root);
  deepStrictEqual(
    { files, named: Str.includes(UNDECODED_NAME)(message) },
    { files: ["a.md"], named: true },
  );
});

/** @hime5 vpa.test.git.in-order */
const IN_ORDER = ["10", "9", "__proto__", "a.md"];

/** @hime5 vpa.test.git.order */
const order = Effect.gen(function* order() {
  const root = yield* committed(
    Rec.fromIterableWith(Arr.reverse(IN_ORDER), (file) => [file, TEXT]),
  );
  const files = yield* listGitFiles(root, []).pipe(Effect.orDie);
  deepStrictEqual(files, IN_ORDER);
});

layer(fixtureLayer)("listGitEntries", (it) => {
  it.effect("tells files, links and submodules apart as they are in the working tree", () =>
    Effect.scoped(kinds),
  );
});

layer(fixtureLayer)("listGitFiles", (it) => {
  it.effect("lists the files of the working tree, not those that only the index has", () =>
    Effect.scoped(workingTree),
  );

  it.effect("lists a link to a file, and neither a broken link nor a link to a directory", () =>
    Effect.scoped(links),
  );

  it.effect("leaves out the repositories inside the repository", () => Effect.scoped(nested));

  it.effect("keeps the order of git for every name", () => Effect.scoped(order));

  it.effect("lists a file once while a merge has conflicts in it", () => Effect.scoped(conflict));

  it.effect("fails with the message of git instead of listing nothing", () =>
    Effect.scoped(outside),
  );

  it.effect("fails while a file has a name that is not UTF-8", () => Effect.scoped(unreadableName));
});
