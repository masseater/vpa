import { SKILL_FILE } from "@r_masseater/glossary";
import { baseName, below, isInside, isWithin, join, parent, segments } from "@r_masseater/quinvaro";
import type { readTarGz } from "@r_masseater/vpa/download";
import { Array as Arr, Option, Predicate, Record as Rec, String as Str, pipe } from "effect";
import type { Effect } from "effect";

/** @internal */
export type TarEntry = Effect.Success<ReturnType<typeof readTarGz>>[number];

/**
 * @hime5 vpa-skills.skill-files.kept-file
 * @internal
 */
export interface KeptFile {
  readonly path: string;
  readonly bytes: Uint8Array;
  readonly mode: number;
}

/**
 * @hime5 vpa-skills.skill-files.skill-files
 * @internal
 */
export interface SkillFiles {
  readonly skillFiles: readonly KeptFile[];
  readonly files: readonly KeptFile[];
}

/** @hime5 vpa-skills.skill-files.links */
type Links = Readonly<Record<string, string>>;

/** @hime5 vpa-skills.skill-files.top */
const TOP = "";

/** @hime5 vpa-skills.skill-files.same-folder */
const SAME_FOLDER: readonly string[] = ["", "."];

/** @hime5 vpa-skills.skill-files.folder-above */
const FOLDER_ABOVE = "..";

/** @hime5 vpa-skills.skill-files.most-links */
const MOST_LINKS = 40;

/** @hime5 vpa-skills.skill-files.no-links-left */
const NO_LINKS_LEFT = 0;

/** @hime5 vpa-skills.skill-files.followed-link */
const FOLLOWED_LINK = 1;

const linksIn = (entries: readonly TarEntry[]): Links =>
  pipe(
    entries,
    Arr.flatMap(({ header }) =>
      pipe(
        Option.fromNullishOr(header.linkTarget),
        Option.map((target): readonly [string, string] => [header.path, target]),
        Option.toArray,
      ),
    ),
    Rec.fromEntries,
  );

const placeFrom =
  (links: Links, left: number) =>
  (folder: string, [segment, ...rest]: readonly string[]): Option.Option<string> => {
    if (Predicate.isUndefined(segment)) {
      return Option.some(folder);
    }
    if (Arr.contains(SAME_FOLDER, segment)) {
      return placeFrom(links, left)(folder, rest);
    }
    if (segment === FOLDER_ABOVE) {
      return pipe(
        Option.liftPredicate(folder, Str.isNonEmpty),
        Option.flatMap((inner) => placeFrom(links, left)(parent(inner), rest)),
      );
    }
    const next = join(folder)(segment);
    return Option.match(Rec.get(links, next), {
      onNone: () => placeFrom(links, left)(next, rest),
      onSome: (target) =>
        pipe(
          Option.liftPredicate(
            segments(target),
            ([first]) => first !== TOP && left > NO_LINKS_LEFT,
          ),
          Option.flatMap((steps) =>
            placeFrom(links, left - FOLLOWED_LINK)(folder, [...steps, ...rest]),
          ),
        ),
    });
  };

const filesAt =
  (entries: readonly TarEntry[], links: Links, followed: readonly string[]) =>
  ({ header, bytes }: TarEntry): readonly KeptFile[] => {
    const { path, mode } = header;
    if (header.type === "File") {
      return [{ path, bytes, mode }];
    }
    if (!Rec.has(links, path) || Arr.contains(followed, path)) {
      return [];
    }
    const filesIn = (place: string): readonly KeptFile[] =>
      pipe(
        entries,
        Arr.filter((entry) => isWithin(place)(entry.header.path)),
        Arr.flatMap(filesAt(entries, links, [...followed, path])),
        Arr.map((file) => ({
          path: Option.match(below(place)(file.path), { onNone: () => path, onSome: join(path) }),
          bytes: file.bytes,
          mode: file.mode,
        })),
      );
    return pipe(
      placeFrom(links, MOST_LINKS)(TOP, segments(path)),
      Option.match({ onNone: () => [], onSome: filesIn }),
    );
  };

/** @internal */
export const skillFilesIn = (entries: readonly TarEntry[]): SkillFiles => {
  const contentOf = filesAt(entries, linksIn(entries), []);
  const skillFiles = pipe(
    entries,
    Arr.filter(({ header }) => baseName(header.path) === SKILL_FILE),
    Arr.flatMap(contentOf),
  );
  const inFolder = pipe(
    skillFiles,
    Arr.map(({ path }) => isInside(parent(path))),
  );
  const isKept = ({ header }: TarEntry): boolean =>
    pipe(
      inFolder,
      Arr.some((isIn) => isIn(header.path)),
    );
  return { skillFiles, files: pipe(entries, Arr.filter(isKept), Arr.flatMap(contentOf)) };
};
