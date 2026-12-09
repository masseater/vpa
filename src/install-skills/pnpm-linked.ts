import { Array as Arr, Effect, FileSystem, Path, String as Str, pipe } from "effect";

/**
 * @hime5 vite-plus-adopt.pnpm-linked.ignore-file
 * @internal
 */
export const PNPM_IGNORE = ".gitignore";

/** @hime5 vite-plus-adopt.pnpm-linked.block-open */
const OPEN = "# pnpm";

/** @hime5 vite-plus-adopt.pnpm-linked.block-close */
const CLOSE = "# pnpm end";

/** @hime5 vite-plus-adopt.pnpm-linked.root-anchor */
const ROOT = "/";

/** @hime5 vite-plus-adopt.pnpm-linked.after-marker */
const AFTER_MARKER = 1;

const namesIn = (text: string): readonly string[] =>
  pipe(
    Str.split("\n")(text),
    Arr.map(Str.trim),
    Arr.dropWhile((line) => line !== OPEN),
    Arr.drop(AFTER_MARKER),
    Arr.takeWhile((line) => line !== CLOSE),
    Arr.filter(Str.startsWith(ROOT)),
    Arr.map(Str.slice(ROOT.length)),
  );

/** @internal */
export const pnpmLinkedNames = (
  skills: string,
): Effect.Effect<readonly string[], never, FileSystem.FileSystem | Path.Path> =>
  Effect.gen(function* readBlock() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const text = yield* fs.readFileString(path.join(skills, PNPM_IGNORE));
    return namesIn(text);
  }).pipe(Effect.orElseSucceed((): readonly string[] => []));
