import { layer as fixtureLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { assertTrue, deepStrictEqual } from "@effect/vitest/utils";
import { Array as Arr, Effect, FileSystem, Path, Record as Rec, String as Str, pipe } from "effect";
import type { Layer, Scope } from "effect";

import { linkInto, readLinks, unlinkOthers } from "./link.ts";

/** @hime5 vpa-skills.test.link.fixture-services */
type FixtureServices = Layer.Success<typeof fixtureLayer> | Scope.Scope;

/** @hime5 vpa-skills.test.link.fixture */
interface Fixture {
  readonly root: string;
  readonly cache: string;
  readonly skills: string;
}

/** @hime5 vpa-skills.test.link.rounds */
const ROUNDS = 30;

/** @hime5 vpa-skills.test.link.pnpm-block */
const PNPM_BLOCK = "/beta\n# pnpm\n/guide\n/manual\n# pnpm end\n/alpha\n";

/** @hime5 vpa-skills.test.link.fixture-of */
const fixture: Effect.Effect<Fixture, never, FixtureServices> = Effect.gen(function* fixtureOf() {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const base = yield* fs.makeTempDirectoryScoped({ prefix: "vpa-skills-" });
  const [root, cache] = [path.join(base, "root"), path.join(base, "cache")];
  const skills = path.join(root, ".agents", "skills");
  yield* fs.makeDirectory(skills, { recursive: true });
  yield* fs.writeFileString(path.join(skills, ".gitkeep"), "");
  yield* Effect.forEach(
    ["old/alpha", "old/beta", "new/alpha", "new/beta"],
    (name) => fs.makeDirectory(path.join(cache, name), { recursive: true }),
    { concurrency: 1 },
  );
  return { root, cache, skills };
}).pipe(Effect.orDie);

const link = (
  { root, cache }: Fixture,
  commit: string,
  names: readonly string[],
): Effect.Effect<readonly string[], never, FixtureServices> =>
  Effect.gen(function* linkNames() {
    const path = yield* Path.Path;
    const before = yield* readLinks(root);
    const links = pipe(
      names,
      Arr.map((name) => ({ source: commit, name, target: path.join(cache, commit, name) })),
    );
    const [, failures] = yield* Effect.partition(links, linkInto(before), { concurrency: 1 });
    yield* unlinkOthers(before, cache, links);
    return pipe(
      failures,
      Arr.map(({ message }) => message),
    );
  }).pipe(Effect.orDie);

const targetOf =
  ({ root, skills }: Fixture) =>
  (name: string): Effect.Effect<readonly [string, string], never, FixtureServices> =>
    Effect.gen(function* read() {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const target = yield* fs.readLink(path.join(skills, name)).pipe(
        Effect.map((found) => path.relative(path.dirname(root), path.resolve(skills, found))),
        Effect.orElseSucceed(() => "no link"),
      );
      return [name, Str.replaceAll(path.sep, "/")(target)];
    });

const targetsIn = (
  at: Fixture,
): Effect.Effect<Readonly<Record<string, string>>, never, FixtureServices> =>
  FileSystem.FileSystem.pipe(
    Effect.flatMap((fs) => fs.readDirectory(at.skills)),
    Effect.orDie,
    Effect.flatMap((names) => Effect.forEach(names, targetOf(at), { concurrency: 1 })),
    Effect.map(Rec.fromEntries),
  );

const linkedByPnpm = (at: Fixture): Effect.Effect<void, never, FixtureServices> =>
  Effect.gen(function* asPnpm() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    yield* fs.writeFileString(path.join(at.skills, ".gitignore"), PNPM_BLOCK);
    const shipped = path.join(at.root, "node_modules", "kit", "skills");
    yield* fs.symlink("../../node_modules/kit/skills/guide", path.join(at.skills, "guide"));
    yield* fs.symlink(path.join(shipped, "manual"), path.join(at.skills, "manual"));
  }).pipe(Effect.orDie);

/** @hime5 vpa-skills.test.link.follows-the-commit */
const followsTheCommit = Effect.gen(function* followsTheCommit() {
  const at = yield* fixture;
  yield* link(at, "old", ["alpha", "beta"]);
  yield* link(at, "new", ["alpha"]);
  const targets = yield* targetsIn(at);
  deepStrictEqual(targets, { ".gitkeep": "no link", alpha: "cache/new/alpha" });
});

/** @hime5 vpa-skills.test.link.keeps-what-pnpm-linked */
const keepsWhatPnpmLinked = Effect.gen(function* keepsWhatPnpmLinked() {
  const at = yield* fixture;
  yield* linkedByPnpm(at);
  yield* link(at, "old", ["alpha", "beta"]);
  yield* link(at, "new", ["beta"]);
  const targets = yield* targetsIn(at);
  deepStrictEqual(targets, {
    ".gitignore": "no link",
    ".gitkeep": "no link",
    beta: "cache/new/beta",
    guide: "root/node_modules/kit/skills/guide",
    manual: "root/node_modules/kit/skills/manual",
  });
});

/** @hime5 vpa-skills.test.link.leaves-the-name-to-pnpm */
const leavesTheNameToPnpm = Effect.gen(function* leavesTheNameToPnpm() {
  const at = yield* fixture;
  yield* linkedByPnpm(at);
  const failures = yield* link(at, "new", ["guide"]);
  const targets = yield* targetsIn(at);
  deepStrictEqual(failures, [
    "pnpm already links guide into .agents/skills. Take it from one place.",
  ]);
  deepStrictEqual(targets["guide"], "root/node_modules/kit/skills/guide");
});

const written = (at: Fixture, name: string): Effect.Effect<void, never, FixtureServices> =>
  Effect.gen(function* byHand() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const folder = path.join(at.skills, name);
    yield* fs.makeDirectory(folder);
    yield* fs.writeFileString(path.join(folder, "SKILL.md"), "by hand");
  }).pipe(Effect.orDie);

const linkedByHand = (at: Fixture): Effect.Effect<void, never, FixtureServices> =>
  Effect.gen(function* byHand() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    yield* fs.symlink("../../docs/skills/ours", path.join(at.skills, "ours"));
    yield* fs.symlink(path.join(at.root, "docs", "yours"), path.join(at.skills, "yours"));
  }).pipe(Effect.orDie);

/** @hime5 vpa-skills.test.link.leaves-what-others-made */
const leavesWhatOthersMade = Effect.gen(function* leavesWhatOthersMade() {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const at = yield* fixture;
  yield* written(at, "mine");
  yield* linkedByHand(at);
  yield* link(at, "new", ["alpha"]);
  const targets = yield* targetsIn(at);
  const text = yield* fs.readFileString(path.join(at.skills, "mine", "SKILL.md"));
  deepStrictEqual(text, "by hand");
  deepStrictEqual(targets, {
    ".gitkeep": "no link",
    alpha: "cache/new/alpha",
    mine: "no link",
    ours: "root/docs/skills/ours",
    yours: "root/docs/yours",
  });
});

/** @hime5 vpa-skills.test.link.refuses-a-taken-name */
const refusesATakenName = Effect.gen(function* refusesATakenName() {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const at = yield* fixture;
  yield* written(at, "alpha");
  const [failure = ""] = yield* link(at, "new", ["alpha", "beta"]);
  const targets = yield* targetsIn(at);
  const text = yield* fs.readFileString(path.join(at.skills, "alpha", "SKILL.md"));
  assertTrue(Str.includes(`${path.join(at.skills, "alpha")} is no link`)(failure), failure);
  deepStrictEqual([text, targets["beta"]], ["by hand", "cache/new/beta"]);
});

/** @hime5 vpa-skills.test.link.sweeps */
const sweepsWhatAKilledRunLeft = Effect.gen(function* sweepsWhatAKilledRunLeft() {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const at = yield* fixture;
  yield* fs.symlink(path.join(at.cache, "new", "alpha"), path.join(at.skills, ".alpha.staged"));
  yield* link(at, "new", ["alpha"]);
  const targets = yield* targetsIn(at);
  deepStrictEqual(targets, { ".gitkeep": "no link", alpha: "cache/new/alpha" });
});

/** @hime5 vpa-skills.test.link.many-at-once */
const manyAtOnce = Effect.gen(function* manyAtOnce() {
  const at = yield* fixture;
  yield* linkedByPnpm(at);
  yield* link(at, "old", ["alpha", "beta"]);
  const failures = yield* Effect.forEach(
    Arr.makeBy(ROUNDS, () => "new"),
    (commit) => link(at, commit, ["alpha"]),
    { concurrency: "unbounded" },
  );
  const targets = yield* targetsIn(at);
  deepStrictEqual(Arr.flatten(failures), []);
  deepStrictEqual(targets, {
    ".gitignore": "no link",
    ".gitkeep": "no link",
    alpha: "cache/new/alpha",
    guide: "root/node_modules/kit/skills/guide",
    manual: "root/node_modules/kit/skills/manual",
  });
});

layer(fixtureLayer)("the links in .agents/skills", (it) => {
  it.effect(
    "follow the commit, and go when their skill is no longer wanted",
    () => followsTheCommit,
  );

  it.effect(
    "stay beside the links and the ignore block that pnpm wrote",
    () => keepsWhatPnpmLinked,
  );

  it.effect("fail when pnpm already links a wanted name", () => leavesTheNameToPnpm);

  it.effect("leave folders and links that others made", () => leavesWhatOthersMade);

  it.effect("take no name of a folder that somebody wrote", () => refusesATakenName);

  it.effect("are freed of what a killed run left", () => sweepsWhatAKilledRunLeft);

  it.effect("come out right when many installs bring them at once", () => manyAtOnce);
});
