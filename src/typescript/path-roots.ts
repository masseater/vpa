import { Option, Predicate, String as Str } from "effect";

import { indexFrom } from "./text-search.ts";

/** Size of the root prefix of a path and whether it comes from a URL. */
interface PathRoot {
  readonly length: number;
  readonly isUrl: boolean;
}

/**
 * Index of the first character, and the root length of a relative path.
 * @hime5 vite-plus-adopt.path-roots.first
 */
const FIRST = 0;

/**
 * Offset of one character, used to step past a separator.
 * @hime5 vite-plus-adopt.path-roots.next
 */
const NEXT = 1;

/**
 * Offset of two characters, used to skip a double separator or a volume letter and colon.
 * @hime5 vite-plus-adopt.path-roots.after-next
 */
const AFTER_NEXT = 2;

/**
 * Root length of a drive path such as C:/.
 * @hime5 vite-plus-adopt.path-roots.dos-root-length
 */
const DOS_ROOT_LENGTH = 3;

/**
 * Root length of a bare drive such as C: with no separator.
 * @hime5 vite-plus-adopt.path-roots.dos-drive-length
 */
const DOS_DRIVE_LENGTH = 2;

/**
 * Length of %3A, the percent-encoded colon after a volume letter in a file URL.
 * @hime5 vite-plus-adopt.path-roots.encoded-separator-length
 */
const ENCODED_SEPARATOR_LENGTH = 3;

/**
 * Forward separator of POSIX paths and URLs.
 * @hime5 vite-plus-adopt.path-roots.slash
 */
const SLASH = "/";

/**
 * Windows separator that also starts UNC paths.
 * @hime5 vite-plus-adopt.path-roots.backslash
 */
const BACKSLASH = "\\";

/**
 * Text between a URL scheme and its authority.
 * @hime5 vite-plus-adopt.path-roots.scheme-separator
 */
const SCHEME_SEPARATOR = "://";

/**
 * Matches a drive letter, colon and separator at the start of a path.
 * @hime5 vite-plus-adopt.path-roots.dos-root
 */
const DOS_ROOT = /^[A-Za-z]:[/\\]/u;

/**
 * Matches a path made only of a drive letter and colon.
 * @hime5 vite-plus-adopt.path-roots.dos-drive
 */
const DOS_DRIVE = /^[A-Za-z]:$/u;

/**
 * Matches a single letter that can name a Windows volume.
 * @hime5 vite-plus-adopt.path-roots.volume-character
 */
const VOLUME_CHARACTER = /^[A-Za-z]$/u;

/**
 * Matches a percent-encoded colon after a volume letter in a file URL.
 * @hime5 vite-plus-adopt.path-roots.encoded-volume-separator
 */
const ENCODED_VOLUME_SEPARATOR = /^%3[Aa]/u;

/**
 * URL scheme of local file URLs, whose volume is part of the root.
 * @hime5 vite-plus-adopt.path-roots.file-scheme
 */
const FILE_SCHEME = "file";

/**
 * Hosts that mean the local machine in a file URL.
 * @hime5 vite-plus-adopt.path-roots.local-authorities
 */
const LOCAL_AUTHORITIES: ReadonlySet<string> = new Set(["", "localhost"]);

/**
 * Root of a path that has none, so it resolves against a base.
 * @hime5 vite-plus-adopt.path-roots.relative
 */
const RELATIVE: PathRoot = { length: FIRST, isUrl: false };

/** Root of a filesystem path of a given length. */
const diskRoot = (length: number): PathRoot => ({ length, isUrl: false });

/** Root of a URL of a given length. */
const urlRoot = (length: number): PathRoot => ({ length, isUrl: true });

/** Tells whether a character can be a Windows drive letter. */
const isVolumeCharacter = (character: string | undefined): boolean =>
  Predicate.isNotUndefined(character) && VOLUME_CHARACTER.test(character);

/**
 * Root of a path starting with a separator: one character for POSIX, or through the server name for
 * UNC.
 */
const posixOrUncRoot = (path: string, separator: string): PathRoot => {
  if (path[NEXT] !== separator) {
    return diskRoot(NEXT);
  }
  return Option.match(indexFrom(path, separator, AFTER_NEXT), {
    onNone: () => diskRoot(path.length),
    onSome: (serverEnd) => diskRoot(serverEnd + NEXT),
  });
};

/** Root of a Windows drive path, if the path starts with one. */
const dosRoot = (path: string): Option.Option<PathRoot> => {
  if (DOS_ROOT.test(path)) {
    return Option.some(diskRoot(DOS_ROOT_LENGTH));
  }
  return Option.liftPredicate(diskRoot(DOS_DRIVE_LENGTH), () => DOS_DRIVE.test(path));
};

/**
 * Position just after the colon, plain or percent-encoded, that follows a volume letter in a file
 * URL.
 */
const fileUrlVolumeSeparatorEnd = (url: string, start: number): Option.Option<number> => {
  if (url[start] === ":") {
    return Option.some(start + NEXT);
  }
  return Option.liftPredicate(start + ENCODED_SEPARATOR_LENGTH, () =>
    ENCODED_VOLUME_SEPARATOR.test(Str.slice(start)(url)),
  );
};

/** Tells whether a URL is a local file URL followed by a volume letter. */
const isLocalFileUrl = (url: string, schemeEnd: number, authorityEnd: number): boolean =>
  Str.slice(FIRST, schemeEnd)(url) === FILE_SCHEME &&
  LOCAL_AUTHORITIES.has(Str.slice(schemeEnd + SCHEME_SEPARATOR.length, authorityEnd)(url)) &&
  isVolumeCharacter(url[authorityEnd + NEXT]);

/** Root of a local file URL that includes its drive, such as file:///C:/. */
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

/** Root of a URL, through its authority and drive when it has one. */
const urlRootOf = (url: string, schemeEnd: number): PathRoot =>
  Option.match(indexFrom(url, SLASH, schemeEnd + SCHEME_SEPARATOR.length), {
    onNone: () => urlRoot(url.length),
    onSome: (authorityEnd) =>
      Option.getOrElse(fileUrlVolumeRoot(url, schemeEnd, authorityEnd), () =>
        urlRoot(authorityEnd + NEXT),
      ),
  });

/** Root of any path, whether POSIX, UNC, drive, URL or relative. */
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

/** Number of leading characters that form a path's root, ported from the TypeScript compiler. */
export const getRootLength = (path: string): number => getPathRoot(path).length;

/** Tells whether a path is absolute on disk rather than relative or a URL. */
export const isRootedDiskPath = (path: string): boolean => {
  const root = getPathRoot(path);
  return root.length > FIRST && !root.isUrl;
};
