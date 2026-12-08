import { captured } from "@r_masseater/node-repo/process";
import { Array as Arr, Effect, FileSystem, Path, pipe } from "effect";
import type { PlatformError } from "effect";
import type { ChildProcessSpawner } from "effect/process";

import { checksFailed, toolFailed } from "#/errors.ts";
import type { VpToolsError } from "#/errors.ts";

import { PNPM_IGNORE, pnpmLinkedNames } from "./pnpm-linked.ts";

/**
 * A skill to expose under .agents/skills, by name and the folder it points to.
 * @internal
 */
export interface Link {
  readonly name: string;
  readonly target: string;
}

/**
 * Platform services needed to create skill links, including a process spawner for Windows
 * junctions.
 * @internal
 */
export type LinkServices =
  | FileSystem.FileSystem
  | Path.Path
  | ChildProcessSpawner.ChildProcessSpawner;

/**
 * Failures that linking skills can end with.
 * @internal
 */
export type LinkError = VpToolsError | PlatformError.PlatformError;

/**
 * Placeholder file that keeps an empty skills folder tracked by git, preserved across refreshes.
 * @hime5 vite-plus-adopt.link.keep-file
 */
const KEEP = ".gitkeep";

/**
 * Creates a Windows directory junction with mklink, which needs no administrator rights unlike
 * symlinks.
 */
const junction = (
  target: string,
  link: string,
): Effect.Effect<void, LinkError, ChildProcessSpawner.ChildProcessSpawner> =>
  captured({
    cwd: ".",
    command: "cmd.exe",
    args: ["/d", "/c", "mklink", "/J", link, target],
  }).pipe(
    Effect.filterOrFail(
      ({ valid }) => valid,
      ({ output }) => toolFailed("mklink")(output),
    ),
    Effect.asVoid,
  );

/** Creates one skill link inside a folder, as a junction on Windows and a symlink elsewhere. */
const linkTo =
  (directory: string) =>
  ({ name, target }: Link): Effect.Effect<void, LinkError, LinkServices> =>
    Effect.gen(function* linkOne() {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const link = path.join(directory, name);
      if (process.platform === "win32") {
        return yield* junction(target, link);
      }
      return yield* fs.symlink(target, link);
    });

/** Tells whether an existing skill link resolves to its intended target. */
const pointsAt =
  (directory: string) =>
  ({
    name,
    target,
  }: Link): Effect.Effect<
    boolean,
    PlatformError.PlatformError,
    FileSystem.FileSystem | Path.Path
  > =>
    Effect.gen(function* readTarget() {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const found = yield* fs.readLink(path.join(directory, name));
      return path.resolve(directory, found) === path.resolve(target);
    });

/**
 * Tells whether the skills folder already holds exactly the expected links and kept files, so no
 * rebuild is needed.
 */
const isCurrent = (
  directory: string,
  links: readonly Link[],
  owned: readonly string[],
): Effect.Effect<boolean, never, FileSystem.FileSystem | Path.Path> =>
  Effect.gen(function* matches() {
    const fs = yield* FileSystem.FileSystem;
    const entries = yield* fs.readDirectory(directory);
    const expected = pipe(
      links,
      Arr.map(({ name }) => name),
      Arr.appendAll([KEEP, PNPM_IGNORE, ...owned]),
    );
    const linked = yield* Effect.forEach(links, pointsAt(directory), { concurrency: 1 });
    const onlyExpected = pipe(
      entries,
      Arr.every((entry) => Arr.contains(expected, entry)),
    );
    return onlyExpected && pipe(linked, Arr.every(Boolean));
  }).pipe(Effect.orElseSucceed(() => false));

/**
 * Inputs for rebuilding the skills folder: the .agents and skills folders, the links to create and
 * the pnpm-owned names to keep.
 */
interface Plan {
  readonly agents: string;
  readonly skills: string;
  readonly links: readonly Link[];
  readonly owned: readonly string[];
}

/** Copies one link that pnpm placed into the staging folder so the rebuild does not drop it. */
const keepOwned =
  (skills: string, next: string) =>
  (name: string): Effect.Effect<void, LinkError, LinkServices> =>
    Effect.gen(function* keepOne() {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const found = yield* fs.readLink(path.join(skills, name));
      if (process.platform === "win32") {
        return yield* linkTo(next)({ name, target: path.resolve(skills, found) });
      }
      return yield* linkTo(next)({ name, target: found });
    });

/** Carries pnpm's ignore file over to the staging folder when there is one. */
const keepIgnoreFile = (
  skills: string,
  next: string,
): Effect.Effect<void, never, FileSystem.FileSystem | Path.Path> =>
  Effect.gen(function* keepFile() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const text = yield* fs.readFileString(path.join(skills, PNPM_IGNORE));
    yield* fs.writeFileString(path.join(next, PNPM_IGNORE), text);
  }).pipe(Effect.ignore);

/** Assembles a fresh skills folder in a temporary staging location next to the current one. */
const buildNext = ({
  agents,
  skills,
  links,
  owned,
}: Plan): Effect.Effect<string, LinkError, LinkServices> =>
  Effect.gen(function* stageLinks() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const next = yield* fs.makeTempDirectory({ directory: agents, prefix: ".skills-next-" });
    yield* Effect.forEach(links, linkTo(next), { concurrency: 1, discard: true });
    yield* Effect.forEach(owned, keepOwned(skills, next), { concurrency: 1, discard: true });
    yield* keepIgnoreFile(skills, next);
    if (yield* fs.exists(path.join(skills, KEEP))) {
      yield* fs.writeFileString(path.join(next, KEEP), "");
    }
    return next;
  });

/**
 * Replaces the skills folder with the staged one by renames, so readers never see a half-built
 * folder.
 */
const swapIn = (
  agents: string,
  skills: string,
  next: string,
): Effect.Effect<void, PlatformError.PlatformError, FileSystem.FileSystem | Path.Path> =>
  Effect.gen(function* replaceDirectory() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    if (!(yield* fs.exists(skills))) {
      return yield* fs.rename(next, skills);
    }
    const previous = yield* fs.makeTempDirectory({ directory: agents, prefix: ".skills-old-" });
    yield* fs.rename(skills, path.join(previous, "skills"));
    yield* fs.rename(next, skills);
    return yield* fs.remove(previous, { recursive: true });
  });

/**
 * Fails when a skill to link has a name pnpm already links there, since one skill must come from
 * one place.
 */
const rejectTaken = (
  links: readonly Link[],
  owned: readonly string[],
): Effect.Effect<void, VpToolsError> => {
  const taken = pipe(
    links,
    Arr.filter(({ name }) => Arr.contains(owned, name)),
    Arr.map(({ name }) => name),
  );
  if (Arr.isReadonlyArrayNonEmpty(taken)) {
    return Effect.fail(
      checksFailed(
        `pnpm already links ${Arr.join(taken, ", ")} into .agents/skills. Take it from one place.`,
      ),
    );
  }
  return Effect.void;
};

/** Rebuilds the skills folder from a plan and swaps it into place. */
const refresh = (plan: Plan): Effect.Effect<void, LinkError, LinkServices> =>
  Effect.gen(function* replaceLinks() {
    const fs = yield* FileSystem.FileSystem;
    yield* fs.makeDirectory(plan.agents, { recursive: true });
    const next = yield* buildNext(plan);
    yield* swapIn(plan.agents, plan.skills, next);
  });

/**
 * Makes .agents/skills under a repository hold the given skill links, rebuilding it only when it
 * differs.
 * @internal
 */
export const linkSkills =
  (root: string) =>
  (links: readonly Link[]): Effect.Effect<void, LinkError, LinkServices> =>
    Effect.gen(function* link() {
      const path = yield* Path.Path;
      const agents = path.join(root, ".agents");
      const skills = path.join(agents, "skills");
      const owned = yield* pnpmLinkedNames(skills);
      yield* rejectTaken(links, owned);
      if (!(yield* isCurrent(skills, links, owned))) {
        yield* refresh({ agents, skills, links, owned });
      }
    });
