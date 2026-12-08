import { Array as Arr, Effect, FileSystem, Path, String as Str, pipe } from "effect";

/**
 * Ignore file in the skills directory where pnpm lists the skills it links.
 * @internal
 * @hime5 vite-plus-adopt.pnpm-linked.ignore-file
 */
export const PNPM_IGNORE = ".gitignore";

/**
 * Comment line that starts the block of skills pnpm links.
 * @hime5 vite-plus-adopt.pnpm-linked.block-open
 */
const OPEN = "# pnpm";

/**
 * Comment line that ends the block of skills pnpm links.
 * @hime5 vite-plus-adopt.pnpm-linked.block-close
 */
const CLOSE = "# pnpm end";

/**
 * Leading slash that anchors each linked skill's entry to the skills directory.
 * @hime5 vite-plus-adopt.pnpm-linked.root-anchor
 */
const ROOT = "/";

/**
 * Lines to skip past the opening comment before the linked entries begin.
 * @hime5 vite-plus-adopt.pnpm-linked.after-marker
 */
const AFTER_MARKER = 1;

/** Reads the skill names listed between the pnpm markers of an ignore file. */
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

/**
 * Lists the skills that pnpm links into a skills directory, or none when its ignore file cannot be
 * read.
 * @internal
 */
export const pnpmLinkedNames = (
  skills: string,
): Effect.Effect<readonly string[], never, FileSystem.FileSystem | Path.Path> =>
  Effect.gen(function* readBlock() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const text = yield* fs.readFileString(path.join(skills, PNPM_IGNORE));
    return namesIn(text);
  }).pipe(Effect.orElseSucceed((): readonly string[] => []));
