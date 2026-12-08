import { Option, Predicate, String as Str } from "effect";

import { indexFrom } from "./text-search.ts";

interface PathRoot {
  readonly length: number;
  readonly isUrl: boolean;
}

/** @hime5 vite-plus-adopt.path-roots.first Index of the first character, and the root length of a relative path. */
const FIRST = 0;

/** @hime5 vite-plus-adopt.path-roots.next Offset of one character, used to step past a separator. */
const NEXT = 1;

/** @hime5 vite-plus-adopt.path-roots.after-next Offset of two characters, used to skip a double separator or a volume letter and colon. */
const AFTER_NEXT = 2;

/** @hime5 vite-plus-adopt.path-roots.dos-root-length Root length of a drive path such as C:/. */
const DOS_ROOT_LENGTH = 3;

/** @hime5 vite-plus-adopt.path-roots.dos-drive-length Root length of a bare drive such as C: with no separator. */
const DOS_DRIVE_LENGTH = 2;

/** @hime5 vite-plus-adopt.path-roots.encoded-separator-length Length of %3A, the percent-encoded colon after a volume letter in a file URL. */
const ENCODED_SEPARATOR_LENGTH = 3;

/** @hime5 vite-plus-adopt.path-roots.slash Forward separator of POSIX paths and URLs. */
const SLASH = "/";

/** @hime5 vite-plus-adopt.path-roots.backslash Windows separator that also starts UNC paths. */
const BACKSLASH = "\\";

/** @hime5 vite-plus-adopt.path-roots.scheme-separator Text between a URL scheme and its authority. */
const SCHEME_SEPARATOR = "://";

/** @hime5 vite-plus-adopt.path-roots.dos-root Matches a drive letter, colon and separator at the start of a path. */
const DOS_ROOT = /^[A-Za-z]:[/\\]/u;

/** @hime5 vite-plus-adopt.path-roots.dos-drive Matches a path made only of a drive letter and colon. */
const DOS_DRIVE = /^[A-Za-z]:$/u;

/** @hime5 vite-plus-adopt.path-roots.volume-character Matches a single letter that can name a Windows volume. */
const VOLUME_CHARACTER = /^[A-Za-z]$/u;

/** @hime5 vite-plus-adopt.path-roots.encoded-volume-separator Matches a percent-encoded colon after a volume letter in a file URL. */
const ENCODED_VOLUME_SEPARATOR = /^%3[Aa]/u;

/** @hime5 vite-plus-adopt.path-roots.file-scheme URL scheme of local file URLs, whose volume is part of the root. */
const FILE_SCHEME = "file";

/** @hime5 vite-plus-adopt.path-roots.local-authorities Hosts that mean the local machine in a file URL. */
const LOCAL_AUTHORITIES: ReadonlySet<string> = new Set(["", "localhost"]);

/** @hime5 vite-plus-adopt.path-roots.relative Root of a path that has none, so it resolves against a base. */
const RELATIVE: PathRoot = { length: FIRST, isUrl: false };

const diskRoot = (length: number): PathRoot => ({ length, isUrl: false });

const urlRoot = (length: number): PathRoot => ({ length, isUrl: true });

const isVolumeCharacter = (character: string | undefined): boolean =>
  Predicate.isNotUndefined(character) && VOLUME_CHARACTER.test(character);

const posixOrUncRoot = (path: string, separator: string): PathRoot => {
  if (path[NEXT] !== separator) {
    return diskRoot(NEXT);
  }
  return Option.match(indexFrom(path, separator, AFTER_NEXT), {
    onNone: () => diskRoot(path.length),
    onSome: (serverEnd) => diskRoot(serverEnd + NEXT),
  });
};

const dosRoot = (path: string): Option.Option<PathRoot> => {
  if (DOS_ROOT.test(path)) {
    return Option.some(diskRoot(DOS_ROOT_LENGTH));
  }
  return Option.liftPredicate(diskRoot(DOS_DRIVE_LENGTH), () => DOS_DRIVE.test(path));
};

const fileUrlVolumeSeparatorEnd = (url: string, start: number): Option.Option<number> => {
  if (url[start] === ":") {
    return Option.some(start + NEXT);
  }
  return Option.liftPredicate(start + ENCODED_SEPARATOR_LENGTH, () =>
    ENCODED_VOLUME_SEPARATOR.test(Str.slice(start)(url)),
  );
};

const isLocalFileUrl = (url: string, schemeEnd: number, authorityEnd: number): boolean =>
  Str.slice(FIRST, schemeEnd)(url) === FILE_SCHEME &&
  LOCAL_AUTHORITIES.has(Str.slice(schemeEnd + SCHEME_SEPARATOR.length, authorityEnd)(url)) &&
  isVolumeCharacter(url[authorityEnd + NEXT]);

const fileUrlVolumeRoot = (
  url: string,
  schemeEnd: number,
  authorityEnd: number,
): Option.Option<PathRoot> =>
  Option.liftPredicate(url, () => isLocalFileUrl(url, schemeEnd, authorityEnd)).pipe(
    Option.flatMap(() => fileUrlVolumeSeparatorEnd(url, authorityEnd + AFTER_NEXT)),
    Option.flatMap((end) => {
      if (url[end] === SLASH) {
        return Option.some(urlRoot(end + NEXT));
      }
      return Option.liftPredicate(urlRoot(end), () => end === url.length);
    }),
  );

const urlRootOf = (url: string, schemeEnd: number): PathRoot =>
  Option.match(indexFrom(url, SLASH, schemeEnd + SCHEME_SEPARATOR.length), {
    onNone: () => urlRoot(url.length),
    onSome: (authorityEnd) =>
      Option.getOrElse(fileUrlVolumeRoot(url, schemeEnd, authorityEnd), () =>
        urlRoot(authorityEnd + NEXT),
      ),
  });

const getPathRoot = (path: string): PathRoot => {
  const [first] = path;
  if (first === SLASH || first === BACKSLASH) {
    return posixOrUncRoot(path, first);
  }
  return dosRoot(path).pipe(
    Option.getOrElse(() =>
      Option.match(Str.indexOf(SCHEME_SEPARATOR)(path), {
        onNone: () => RELATIVE,
        onSome: (schemeEnd) => urlRootOf(path, schemeEnd),
      }),
    ),
  );
};

export const getRootLength = (path: string): number => getPathRoot(path).length;

export const isRootedDiskPath = (path: string): boolean => {
  const root = getPathRoot(path);
  return root.length > FIRST && !root.isUrl;
};
