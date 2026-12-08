import { isInside } from "@r_masseater/path-kit";
import {
  Array as Arr,
  Config,
  Effect,
  Exit,
  Option,
  Record as Rec,
  Redacted,
  Schema,
  String as Str,
  pipe,
} from "effect";
import { HttpClientRequest } from "effect/http";
import type { HttpClient } from "effect/http";
import { parse } from "yaml";

import type { RemoteSkillSource } from "#/config/index.ts";
import { checksFailed, toolFailed } from "#/errors.ts";
import type { VpToolsError } from "#/errors.ts";
import { fetchBytes } from "#/http.ts";
import { readTarGz } from "#/tar-gz.ts";
import type { TarEntry } from "#/tar-gz.ts";

/** @internal */
export interface Declared {
  readonly repository: string;
  readonly source: RemoteSkillSource;
}

/** @internal */
export interface FoundSkill {
  readonly name: string;
  readonly directory: string;
}

/** @hime5 vite-plus-adopt.archive.path-separator Path separator used in archive entry paths. @internal */
export const SEPARATOR = "/";

/** @hime5 vite-plus-adopt.archive.skill-file File whose presence marks a folder as a skill. */
const SKILL_FILE = "SKILL.md";

/** @hime5 vite-plus-adopt.archive.frontmatter-pattern Pattern capturing the YAML block at the top of a skill file. */
const FRONTMATTER = /^---\r?\n(?<yaml>[\s\S]*?)\r?\n---/u;

/** @hime5 vite-plus-adopt.archive.next-offset Offset past a separator to the following segment. */
const NEXT = 1;

/** @hime5 vite-plus-adopt.archive.start Index slices begin at for parents and short commits. */
const START = 0;

/** @hime5 vite-plus-adopt.archive.single Count of folders a skill name may appear in before it is duplicated. */
const SINGLE = 1;

/** @hime5 vite-plus-adopt.archive.short-commit Length a commit hash is cut to in labels. */
const SHORT_COMMIT = 7;

const Frontmatter = Schema.Struct({ name: Schema.String });

const decodeFrontmatter = Schema.decodeUnknownOption(Frontmatter);

const parseYaml = Option.liftThrowable((yaml: string): unknown => parse(yaml));

const nameOf = (markdown: string): Option.Option<string> =>
  pipe(
    Option.fromNullishOr(FRONTMATTER.exec(markdown)),
    Option.flatMap((found) => Option.fromNullishOr(found.groups)),
    Option.flatMap((groups) => Rec.get(groups, "yaml")),
    Option.flatMap(parseYaml),
    Option.flatMap(decodeFrontmatter),
    Option.map(({ name }) => name),
  );

const afterFirstSegment = (path: string): string =>
  pipe(
    path,
    Str.indexOf(SEPARATOR),
    Option.match({ onNone: () => path, onSome: (at) => Str.slice(at + NEXT)(path) }),
  );

const withoutTopDirectory = ({ header, bytes }: TarEntry): TarEntry => ({
  header: { ...header, path: afterFirstSegment(header.path) },
  bytes,
});

const parentOf = (path: string): string =>
  pipe(
    path,
    Str.lastIndexOf(SEPARATOR),
    Option.match({ onNone: () => "", onSome: (at) => Str.slice(START, at)(path) }),
  );

const isSkillFile =
  (roots: readonly string[]) =>
  (entry: TarEntry): boolean =>
    entry.header.type === "File" &&
    (entry.header.path === SKILL_FILE ||
      Str.endsWith(`${SEPARATOR}${SKILL_FILE}`)(entry.header.path)) &&
    pipe(
      roots,
      Arr.some((root) => isInside(root)(entry.header.path)),
    );

/** @hime5 vite-plus-adopt.archive.whole-repository Folder list meaning the whole repository when none is declared. */
const WHOLE_REPOSITORY: readonly string[] = [""];

const rootsOf = (root: Declared["source"]["root"]): readonly string[] =>
  pipe(
    Option.fromNullishOr(root),
    Option.match({ onNone: () => WHOLE_REPOSITORY, onSome: Arr.ensure }),
  );

interface Candidate {
  readonly directory: string;
  readonly name: Option.Option<string>;
}

const isOutermost =
  (candidates: readonly Candidate[]) =>
  ({ directory }: Candidate): boolean =>
    !pipe(
      candidates,
      Arr.some((other) => other.directory !== directory && isInside(other.directory)(directory)),
    );

const toFound = ({ directory, name }: Candidate): readonly FoundSkill[] =>
  pipe(
    name,
    Option.map((found): FoundSkill => ({ name: found, directory })),
    Option.toArray,
  );

const duplicatesOf = (found: readonly FoundSkill[]): readonly string[] =>
  pipe(
    found,
    Arr.groupBy(({ name }) => name),
    Rec.filter((group) => group.length > SINGLE),
    Rec.keys,
  );

/** @internal */
export const skillsIn =
  ({ repository, source }: Declared) =>
  (entries: readonly TarEntry[]): Effect.Effect<readonly FoundSkill[], VpToolsError> => {
    const decoder = new TextDecoder();
    const roots = rootsOf(source.root);
    const candidates = pipe(
      entries,
      Arr.filter(isSkillFile(roots)),
      Arr.map(({ header, bytes }): Candidate => ({
        directory: parentOf(header.path),
        name: nameOf(decoder.decode(bytes)),
      })),
    );
    const found = pipe(candidates, Arr.filter(isOutermost(candidates)), Arr.flatMap(toFound));
    const duplicated = duplicatesOf(found);
    if (Arr.isReadonlyArrayNonEmpty(duplicated)) {
      return Effect.fail(
        checksFailed(
          `${repository} declares ${Arr.join(duplicated, ", ")} in more than one folder`,
        ),
      );
    }
    return Effect.succeed(found);
  };

/** @internal */
export const labelOf = ({ repository, source }: Declared): string =>
  `${repository}@${Str.slice(START, SHORT_COMMIT)(source.commit)}`;

const codeload = ({ repository, source }: Declared): HttpClientRequest.HttpClientRequest =>
  HttpClientRequest.get(`https://codeload.github.com/${repository}/tar.gz/${source.commit}`);

const api =
  ({ repository, source }: Declared) =>
  (token: Redacted.Redacted): HttpClientRequest.HttpClientRequest =>
    HttpClientRequest.get(
      `https://api.github.com/repos/${repository}/tarball/${source.commit}`,
    ).pipe(HttpClientRequest.bearerToken(Redacted.value(token)));

/** @hime5 vite-plus-adopt.archive.github-token Token from the environment used when the public download fails. */
const githubToken: Effect.Effect<Option.Option<Redacted.Redacted>> = Config.option(
  Config.Redacted("GITHUB_TOKEN"),
).pipe(Effect.orElseSucceed(Option.none));

const download = (
  declared: Declared,
): Effect.Effect<Uint8Array, VpToolsError, HttpClient.HttpClient> =>
  Effect.gen(function* downloadArchive() {
    const fromCodeload = yield* codeload(declared).pipe(fetchBytes, Effect.exit);
    const token = yield* githubToken;
    if (Exit.isSuccess(fromCodeload) || Option.isNone(token)) {
      return yield* fromCodeload;
    }
    return yield* token.value.pipe(api(declared), fetchBytes);
  }).pipe(Effect.mapError(toolFailed(`downloading ${declared.repository}`)));

/** @internal */
export const downloadEntries = (
  declared: Declared,
): Effect.Effect<readonly TarEntry[], VpToolsError, HttpClient.HttpClient> =>
  download(declared).pipe(Effect.flatMap(readTarGz), Effect.map(Arr.map(withoutTopDirectory)));
