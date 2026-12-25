import { layer as fixtureLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { assertTrue, deepStrictEqual } from "@effect/vitest/utils";
import { Array as Arr, Effect, Exit, FileSystem, Path } from "effect";
import type { Scope } from "effect";

import { placeLink } from "./link.ts";

/** @hime5 vpa.test.link.fixture-services */
type FixtureServices = FileSystem.FileSystem | Path.Path | Scope.Scope;

/** @hime5 vpa.test.link.fixture */
interface Fixture {
  readonly old: string;
  readonly fresh: string;
  readonly links: string;
  readonly link: string;
}

/** @hime5 vpa.test.link.rounds */
const ROUNDS = 50;

const fixture = (): Effect.Effect<Fixture, never, FixtureServices> =>
  Effect.gen(function* fixtureOf() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const root = yield* fs.makeTempDirectoryScoped({ prefix: "vpa-link-" });
    const old = path.join(root, "old");
    const fresh = path.join(root, "fresh");
    yield* fs.makeDirectory(old);
    yield* fs.makeDirectory(fresh);
    yield* fs.writeFileString(path.join(old, "own.txt"), "old");
    const links = path.join(root, "bin", "nested");
    return { old, fresh, links, link: path.join(links, "tool") };
  }).pipe(Effect.orDie);

/** @hime5 vpa.test.link.replaces-directory-link */
const replacesDirectoryLink = Effect.gen(function* replacesDirectoryLink() {
  const fs = yield* FileSystem.FileSystem;
  const { old, fresh, links, link } = yield* fixture();
  yield* placeLink(old, link);
  yield* placeLink(fresh, link);
  const target = yield* fs.readLink(link);
  const inOld = yield* fs.readDirectory(old);
  const inLinks = yield* fs.readDirectory(links);
  deepStrictEqual(
    { target, inOld, inLinks },
    { target: fresh, inOld: ["own.txt"], inLinks: ["tool"] },
  );
});

/** @hime5 vpa.test.link.many-at-once */
const manyAtOnce = Effect.gen(function* manyAtOnce() {
  const fs = yield* FileSystem.FileSystem;
  const { old, fresh, links, link } = yield* fixture();
  yield* placeLink(old, link);
  const looks = yield* Effect.forEach(
    Arr.flatten(Arr.makeBy(ROUNDS, () => [old, fresh])),
    (target) => placeLink(target, link).pipe(Effect.andThen(fs.readLink(link))),
    { concurrency: "unbounded" },
  );
  const others = Arr.difference(looks, [old, fresh]);
  const inLinks = yield* fs.readDirectory(links);
  deepStrictEqual({ others, inLinks }, { others: [], inLinks: ["tool"] });
});

/** @hime5 vpa.test.link.replaces-file */
const replacesFile = Effect.gen(function* replacesFile() {
  const fs = yield* FileSystem.FileSystem;
  const { fresh, links, link } = yield* fixture();
  yield* fs.makeDirectory(links, { recursive: true });
  yield* fs.writeFileString(link, "a real file");
  yield* placeLink(fresh, link);
  const target = yield* fs.readLink(link);
  const inLinks = yield* fs.readDirectory(links);
  deepStrictEqual({ target, inLinks }, { target: fresh, inLinks: ["tool"] });
});

/** @hime5 vpa.test.link.keeps-directory */
const keepsDirectory = Effect.gen(function* keepsDirectory() {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const { fresh, links, link } = yield* fixture();
  yield* fs.makeDirectory(link, { recursive: true });
  yield* fs.writeFileString(path.join(link, "own.txt"), "mine");
  const placed = yield* Effect.exit(placeLink(fresh, link));
  const inLink = yield* fs.readDirectory(link);
  const inLinks = yield* fs.readDirectory(links);
  assertTrue(Exit.isFailure(placed));
  deepStrictEqual({ inLink, inLinks }, { inLink: ["own.txt"], inLinks: ["tool"] });
});

layer(fixtureLayer)("placeLink", (it) => {
  it.effect("replaces a link to a directory and writes nothing into that directory", () =>
    Effect.scoped(replacesDirectoryLink),
  );

  it.effect("always leaves one whole link when many place it at once", () =>
    Effect.scoped(manyAtOnce),
  );

  it.effect("replaces a real file in the way", () => Effect.scoped(replacesFile));

  it.effect("fails on a real directory in the way, keeps it and leaves nothing beside it", () =>
    Effect.scoped(keepsDirectory),
  );
});
