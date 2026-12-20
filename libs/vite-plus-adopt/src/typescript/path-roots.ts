import { Option, Predicate, String as Str } from "effect";

import { indexFrom } from "./text-search.ts";

/** @hime5 vite-plus-adopt.path-roots.path-root */
interface PathRoot {
  readonly length: number;
  readonly isUrl: boolean;
}

/** @hime5 vite-plus-adopt.path-roots.first */
const FIRST = 0;

/** @hime5 vite-plus-adopt.path-roots.next */
const NEXT = 1;

/** @hime5 vite-plus-adopt.path-roots.after-next */
const AFTER_NEXT = 2;

/** @hime5 vite-plus-adopt.path-roots.dos-root-length */
const DOS_ROOT_LENGTH = 3;

/** @hime5 vite-plus-adopt.path-roots.dos-drive-length */
const DOS_DRIVE_LENGTH = 2;

/** @hime5 vite-plus-adopt.path-roots.encoded-separator-length */
const ENCODED_SEPARATOR_LENGTH = 3;

/** @hime5 vite-plus-adopt.path-roots.slash */
const SLASH = "/";

/** @hime5 vite-plus-adopt.path-roots.backslash */
const BACKSLASH = "\\";

/** @hime5 vite-plus-adopt.path-roots.scheme-separator */
const SCHEME_SEPARATOR = "://";

/** @hime5 vite-plus-adopt.path-roots.volume-character */
const VOLUME_CHARACTER = /^[A-Za-z]$/u;

/** @hime5 vite-plus-adopt.path-roots.encoded-volume-separator */
const ENCODED_VOLUME_SEPARATOR = "%3a";

/** @hime5 vite-plus-adopt.path-roots.file-scheme */
const FILE_SCHEME = "file";

/** @hime5 vite-plus-adopt.path-roots.local-authorities */
const LOCAL_AUTHORITIES: ReadonlySet<string> = new Set(["", "localhost"]);

/** @hime5 vite-plus-adopt.path-roots.relative */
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
  if (!isVolumeCharacter(path[FIRST]) || path[NEXT] !== ":") {
    return Option.none();
  }
  const third = path[AFTER_NEXT];
  if (third === SLASH || third === BACKSLASH) {
    return Option.some(diskRoot(DOS_ROOT_LENGTH));
  }
  return Option.liftPredicate(diskRoot(DOS_DRIVE_LENGTH), () => path.length === DOS_DRIVE_LENGTH);
};

const fileUrlVolumeSeparatorEnd = (url: string, start: number): Option.Option<number> => {
  if (url[start] === ":") {
    return Option.some(start + NEXT);
  }
  return Option.liftPredicate(start + ENCODED_SEPARATOR_LENGTH, () =>
    Str.startsWith(ENCODED_VOLUME_SEPARATOR)(Str.toLowerCase(Str.slice(start)(url))),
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
