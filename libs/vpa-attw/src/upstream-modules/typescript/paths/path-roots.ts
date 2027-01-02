import { Option, Predicate, String as Str } from "effect";

import { indexFrom } from "./text-search.ts";

/** @hime5 vpa-attw.path-roots.path-root */
interface PathRoot {
  readonly length: number;
  readonly isUrl: boolean;
}

/** @hime5 vpa-attw.path-roots.path-start */
const PATH_START = 0;

/** @hime5 vpa-attw.path-roots.rootless-length */
const ROOTLESS_LENGTH = 0;

/** @hime5 vpa-attw.path-roots.separator-width */
const SEPARATOR_WIDTH = 1;

/** @hime5 vpa-attw.path-roots.drive-colon-at */
const DRIVE_COLON_AT = 1;

/** @hime5 vpa-attw.path-roots.after-next */
const AFTER_NEXT = 2;

/** @hime5 vpa-attw.path-roots.dos-root-length */
const DOS_ROOT_LENGTH = 3;

/** @hime5 vpa-attw.path-roots.dos-drive-length */
const DOS_DRIVE_LENGTH = 2;

/** @hime5 vpa-attw.path-roots.encoded-separator-length */
const ENCODED_SEPARATOR_LENGTH = 3;

/** @hime5 vpa-attw.path-roots.slash */
const SLASH = "/";

/** @hime5 vpa-attw.path-roots.backslash */
const BACKSLASH = "\\";

/** @hime5 vpa-attw.path-roots.scheme-separator */
const SCHEME_SEPARATOR = "://";

/** @hime5 vpa-attw.path-roots.volume-character */
const VOLUME_CHARACTER = /^[A-Za-z]$/u;

/** @hime5 vpa-attw.path-roots.encoded-volume-separator */
const ENCODED_VOLUME_SEPARATOR = "%3a";

/** @hime5 vpa-attw.path-roots.file-scheme */
const FILE_SCHEME = "file";

/** @hime5 vpa-attw.path-roots.local-authorities */
const LOCAL_AUTHORITIES: ReadonlySet<string> = new Set(["", "localhost"]);

/** @hime5 vpa-attw.path-roots.relative */
const RELATIVE: PathRoot = { length: ROOTLESS_LENGTH, isUrl: false };

const diskRoot = (length: number): PathRoot => ({ length, isUrl: false });

const urlRoot = (length: number): PathRoot => ({ length, isUrl: true });

const isVolumeCharacter = (character: string | undefined): boolean =>
  Predicate.isNotUndefined(character) && VOLUME_CHARACTER.test(character);

const posixOrUncRoot = (path: string, separator: string): PathRoot => {
  if (path[SEPARATOR_WIDTH] !== separator) {
    return diskRoot(SEPARATOR_WIDTH);
  }
  return Option.match(indexFrom(path, separator, AFTER_NEXT), {
    onNone: () => diskRoot(path.length),
    onSome: (serverEnd) => diskRoot(serverEnd + SEPARATOR_WIDTH),
  });
};

const dosRoot = (path: string): Option.Option<PathRoot> => {
  if (!isVolumeCharacter(path[PATH_START]) || path[DRIVE_COLON_AT] !== ":") {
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
    return Option.some(start + SEPARATOR_WIDTH);
  }
  return Option.liftPredicate(start + ENCODED_SEPARATOR_LENGTH, () =>
    Str.startsWith(ENCODED_VOLUME_SEPARATOR)(Str.toLowerCase(Str.slice(start)(url))),
  );
};

const isLocalFileUrl = (url: string, schemeEnd: number, authorityEnd: number): boolean =>
  Str.slice(PATH_START, schemeEnd)(url) === FILE_SCHEME &&
  LOCAL_AUTHORITIES.has(Str.slice(schemeEnd + SCHEME_SEPARATOR.length, authorityEnd)(url)) &&
  isVolumeCharacter(url[authorityEnd + SEPARATOR_WIDTH]);

const fileUrlVolumeRoot = (
  url: string,
  schemeEnd: number,
  authorityEnd: number,
): Option.Option<PathRoot> =>
  Option.liftPredicate(url, () => isLocalFileUrl(url, schemeEnd, authorityEnd)).pipe(
    Option.flatMap(() => fileUrlVolumeSeparatorEnd(url, authorityEnd + AFTER_NEXT)),
    Option.flatMap((end) => {
      if (url[end] === SLASH) {
        return Option.some(urlRoot(end + SEPARATOR_WIDTH));
      }
      return Option.liftPredicate(urlRoot(end), () => end === url.length);
    }),
  );

const urlRootOf = (url: string, schemeEnd: number): PathRoot =>
  Option.match(indexFrom(url, SLASH, schemeEnd + SCHEME_SEPARATOR.length), {
    onNone: () => urlRoot(url.length),
    onSome: (authorityEnd) =>
      Option.getOrElse(fileUrlVolumeRoot(url, schemeEnd, authorityEnd), () =>
        urlRoot(authorityEnd + SEPARATOR_WIDTH),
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
  return root.length > ROOTLESS_LENGTH && !root.isUrl;
};
