import { SKILL_FILE } from "@r_masseater/glossary";
import { segments } from "@r_masseater/quinvaro";
import { checksFailed } from "@r_masseater/vpa";
import { Array as Arr, Effect, FileSystem, Option, Path, pipe } from "effect";

import type { SkillSelection } from "#/settings.ts";

import type { FileServices } from "./cached.ts";
import type { Link } from "./link.ts";
import { selectSkills } from "./select.ts";

type VpaError = ReturnType<typeof checksFailed>;

/** @hime5 vpa-skills.local.whole-folder */
const WHOLE_FOLDER: readonly string[] = [""];

/** @hime5 vpa-skills.local.concurrency */
const CONCURRENCY = 8;

/**
 * @hime5 vpa-skills.local.local-declared
 * @internal
 */
export interface LocalDeclared {
  readonly directory: string;
  readonly skills: SkillSelection;
}

const hasSkillFile = (
  base: string,
): ((name: string) => Effect.Effect<boolean, never, FileServices>) =>
  Effect.fn(
    function* checkSkillFile(name: string) {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      return yield* fs.exists(path.join(base, name, SKILL_FILE));
    },
    Effect.tapError(Effect.logDebug),
    Effect.orElseSucceed(() => false),
  );

/** @internal */
export const resolveLocal = (
  root: string,
): ((request: LocalDeclared) => Effect.Effect<readonly Link[], VpaError, FileServices>) =>
  Effect.fn(function* resolveLocalSource({
    directory,
    skills,
  }: LocalDeclared): Effect.fn.Return<readonly Link[], VpaError, FileServices> {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const base = path.join(root, ...segments(directory));
    const entries = yield* fs
      .readDirectory(base)
      .pipe(Effect.mapError(() => checksFailed(`${directory} is not a folder`)));
    const names = yield* Effect.filter(entries, hasSkillFile(base), {
      concurrency: CONCURRENCY,
    });
    const folders = pipe(
      names,
      Arr.map((name) => ({ directory: name, name: Option.some(name) })),
    );
    const found = yield* Effect.fromResult(
      selectSkills({ label: directory, roots: WHOLE_FOLDER, skills })(folders),
    ).pipe(Effect.mapError(checksFailed));
    return pipe(
      found,
      Arr.map(({ name }): Link => ({ source: directory, name, target: path.join(base, name) })),
    );
  });
