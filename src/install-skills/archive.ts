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

/**
 * A GitHub repository with the commit and folders its skills are installed from.
 * @internal
 */
export interface Declared {
  readonly repository: string;
  readonly source: RemoteSkillSource;
}

/**
 * A skill found in a downloaded archive with the folder holding it.
 * @internal
 */
export interface FoundSkill {
  readonly name: string;
  readonly directory: string;
}

/**
 * Path separator used in archive entry paths.
 * @internal
 * @hime5 vite-plus-adopt.archive.path-separator
 */
export const SEPARATOR = "/";

/**
 * File whose presence marks a folder as a skill.
 * @hime5 vite-plus-adopt.archive.skill-file
 */
const SKILL_FILE = "SKILL.md";

/**
 * Pattern capturing the YAML block at the top of a skill file.
 * @hime5 vite-plus-adopt.archive.frontmatter-pattern
 */
const FRONTMATTER = /^---\r?\n(?<yaml>[\s\S]*?)\r?\n---/u;

/**
 * Offset past a separator to the following segment.
 * @hime5 vite-plus-adopt.archive.next-offset
 */
const NEXT = 1;

/**
 * Index slices begin at for parents and short commits.
 * @hime5 vite-plus-adopt.archive.start
 */
const START = 0;

/**
 * Count of folders a skill name may appear in before it is duplicated.
 * @hime5 vite-plus-adopt.archive.single
 */
const SINGLE = 1;

/**
 * Length a commit hash is cut to in labels.
 * @hime5 vite-plus-adopt.archive.short-commit
 */
const SHORT_COMMIT = 7;

/** Shape the YAML header of a skill file must have, giving its name. */
const Frontmatter = Schema.Struct({ name: Schema.String });

/** Validates parsed YAML as a skill header, yielding nothing when it does not fit. */
const decodeFrontmatter = Schema.decodeUnknownOption(Frontmatter);

/** Parses YAML without throwing, yielding nothing on bad syntax. */
const parseYaml = Option.liftThrowable((yaml: string): unknown => parse(yaml));

/** Reads the skill name from a skill file's header. */
const nameOf = (markdown: string): Option.Option<string> =>
  pipe(
    Option.fromNullishOr(FRONTMATTER.exec(markdown)),
    Option.flatMap((found) => Option.fromNullishOr(found.groups)),
    Option.flatMap((groups) => Rec.get(groups, "yaml")),
    Option.flatMap(parseYaml),
    Option.flatMap(decodeFrontmatter),
    Option.map(({ name }) => name),
  );

/** Drops the leading folder of a path. */
const afterFirstSegment = (path: string): string =>
  pipe(
    path,
    Str.indexOf(SEPARATOR),
    Option.match({ onNone: () => path, onSome: (at) => Str.slice(at + NEXT)(path) }),
  );

/** Strips the commit folder GitHub wraps every tarball entry in. */
const withoutTopDirectory = ({ header, bytes }: TarEntry): TarEntry => ({
  header: { ...header, path: afterFirstSegment(header.path) },
  bytes,
});

/** Folder that holds a path, empty at the top level. */
const parentOf = (path: string): string =>
  pipe(
    path,
    Str.lastIndexOf(SEPARATOR),
    Option.match({ onNone: () => "", onSome: (at) => Str.slice(START, at)(path) }),
  );

/** Tells whether an archive entry is a skill file under one of the declared folders. */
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

/**
 * Folder list meaning the whole repository when none is declared.
 * @hime5 vite-plus-adopt.archive.whole-repository
 */
const WHOLE_REPOSITORY: readonly string[] = [""];

/** Folders skills are searched in, from one, several or none declared. */
const rootsOf = (root: Declared["source"]["root"]): readonly string[] =>
  pipe(
    Option.fromNullishOr(root),
    Option.match({ onNone: () => WHOLE_REPOSITORY, onSome: Arr.ensure }),
  );

/** Folder of a skill file with the name read from it, if any. */
interface Candidate {
  readonly directory: string;
  readonly name: Option.Option<string>;
}

/** Tells whether no other skill folder contains this one, so bundled sub-skills are ignored. */
const isOutermost =
  (candidates: readonly Candidate[]) =>
  ({ directory }: Candidate): boolean =>
    !pipe(
      candidates,
      Arr.some((other) => other.directory !== directory && isInside(other.directory)(directory)),
    );

/** Keeps a candidate that has a name as a found skill. */
const toFound = ({ directory, name }: Candidate): readonly FoundSkill[] =>
  pipe(
    name,
    Option.map((found): FoundSkill => ({ name: found, directory })),
    Option.toArray,
  );

/** Skill names declared in more than one folder. */
const duplicatesOf = (found: readonly FoundSkill[]): readonly string[] =>
  pipe(
    found,
    Arr.groupBy(({ name }) => name),
    Rec.filter((group) => group.length > SINGLE),
    Rec.keys,
  );

/**
 * Finds the skills of an archive, failing when a name appears twice.
 * @internal
 */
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

/**
 * Short name for a source in messages, its repository and abbreviated commit.
 * @internal
 */
export const labelOf = ({ repository, source }: Declared): string =>
  `${repository}@${Str.slice(START, SHORT_COMMIT)(source.commit)}`;

/** Request for the public tarball of a commit. */
const codeload = ({ repository, source }: Declared): HttpClientRequest.HttpClientRequest =>
  HttpClientRequest.get(`https://codeload.github.com/${repository}/tar.gz/${source.commit}`);

/** Request for a commit's tarball through the authenticated API, for private repositories. */
const api =
  ({ repository, source }: Declared) =>
  (token: Redacted.Redacted): HttpClientRequest.HttpClientRequest =>
    HttpClientRequest.get(
      `https://api.github.com/repos/${repository}/tarball/${source.commit}`,
    ).pipe(HttpClientRequest.bearerToken(Redacted.value(token)));

/**
 * Token from the environment used when the public download fails.
 * @hime5 vite-plus-adopt.archive.github-token
 */
const githubToken: Effect.Effect<Option.Option<Redacted.Redacted>> = Config.option(
  Config.Redacted("GITHUB_TOKEN"),
).pipe(Effect.orElseSucceed(Option.none));

/**
 * Downloads a commit's tarball, retrying through the API with a token when the public one fails.
 */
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

/**
 * Downloads and unpacks the files of a declared source with paths relative to the repository.
 * @internal
 */
export const downloadEntries = (
  declared: Declared,
): Effect.Effect<readonly TarEntry[], VpToolsError, HttpClient.HttpClient> =>
  download(declared).pipe(Effect.flatMap(readTarGz), Effect.map(Arr.map(withoutTopDirectory)));
