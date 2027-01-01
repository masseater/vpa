import { checksFailed } from "@r_masseater/vpa";
import type { installAll } from "@r_masseater/vpa";
import {
  Array as Arr,
  Config,
  Effect,
  FileSystem,
  Option,
  Stream,
  String as Str,
  pipe,
} from "effect";
import { ChildProcess } from "effect/process";
import type { ChildProcessSpawner } from "effect/process";

/** @hime5 vpa-commitlint.message-file.scissors */
const SCISSORS = " ------------------------ >8 ------------------------";

/** @hime5 vpa-commitlint.message-file.no-editor */
const NO_EDITOR = ":";

/** @hime5 vpa-commitlint.message-file.success */
const SUCCESS = 0;

type ToolError = Effect.Error<typeof installAll>;

/** @hime5 vpa-commitlint.message-file.services */
type Services = ChildProcessSpawner.ChildProcessSpawner | FileSystem.FileSystem;

/** @hime5 vpa-commitlint.message-file.git-opened-an-editor */
const gitOpenedAnEditor = Effect.gen(function* opened() {
  const index = yield* Config.option(Config.String("GIT_INDEX_FILE"));
  const editor = yield* Config.option(Config.String("GIT_EDITOR"));
  return Option.isSome(index) && !Option.contains(editor, NO_EDITOR);
}).pipe(Effect.orDie);

const aboveScissors = (text: string): string =>
  pipe(
    Str.split(text, "\n"),
    Arr.takeWhile((line) => !Str.endsWith(SCISSORS)(line)),
    Arr.join("\n"),
  );

const textOf = (bytes: Uint8Array): string =>
  new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes);

const withoutComments = (
  root: string,
  text: string,
): Effect.Effect<string, ToolError, ChildProcessSpawner.ChildProcessSpawner> =>
  Effect.gen(function* stripspace() {
    const input = new TextEncoder().encode(text);
    const git = yield* ChildProcess.make("git", ["stripspace", "--strip-comments"], {
      cwd: root,
      stdin: Stream.make(input),
      stderr: "inherit",
    });
    const bytes = yield* Stream.mkUint8Array(git.stdout);
    const code = yield* git.exitCode;
    if (code !== SUCCESS) {
      return yield* checksFailed(`git stripspace failed with exit code ${String(code)}`);
    }
    return textOf(bytes);
  }).pipe(Effect.scoped);

/** @internal */
export const readMessageFile = (
  root: string,
  file: string,
): Effect.Effect<string, ToolError, Services> =>
  Effect.gen(function* read() {
    const fs = yield* FileSystem.FileSystem;
    const bytes = yield* fs.readFile(file);
    const text = textOf(bytes);
    const edited = yield* gitOpenedAnEditor;
    if (!edited) {
      return text;
    }
    return yield* withoutComments(root, aboveScissors(text));
  });
