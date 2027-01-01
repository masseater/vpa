import { JSON_EXTENSION, SCRIPT_EXTENSIONS } from "@r_masseater/glossary";
import { publicEntriesOf } from "@r_masseater/pnpm-files";
import { extensionOf, hasExtension, stringsIn, withoutPrefix } from "@r_masseater/quinvaro";
import { Array as Arr, Option, Predicate, Record as Rec, String as Str, pipe } from "effect";

/** @hime5 vpa-attw.entry-points.wildcard */
const WILDCARD = "*";

/** @hime5 vpa-attw.entry-points.target-prefix */
const TARGET_PREFIX = "./";

/** @hime5 vpa-attw.entry-points.entry-fields */
const ENTRY_FIELDS = ["exports", "main", "types", "typings"];

/**
 * @hime5 vpa-attw.entry-points.contents
 * @internal
 */
export interface Contents {
  readonly manifest: Readonly<Record<string, unknown>>;
  readonly files: readonly string[];
}

/**
 * @hime5 vpa-attw.entry-points.entry-points
 * @internal
 */
export interface EntryPoints {
  readonly withoutCode: readonly string[];
  readonly wildcards: readonly string[];
  readonly offersNothing: boolean;
}

const isCode = hasExtension(SCRIPT_EXTENSIONS);

const isTyped = hasExtension([...SCRIPT_EXTENSIONS, JSON_EXTENSION]);

const isWithoutCode = (file: string): boolean => Option.isSome(extensionOf(file)) && !isTyped(file);

const withoutCodeIn = ({ manifest }: Contents): readonly string[] =>
  pipe(
    publicEntriesOf({ exports: manifest["exports"] }),
    Arr.filter(({ targets }) =>
      pipe(
        targets,
        Arr.every(({ file }) => isWithoutCode(file)),
      ),
    ),
    Arr.map(({ subpath }) => subpath),
  );

const isMatchedBy = (target: string): ((file: string) => boolean) => {
  const parts = pipe(target, withoutPrefix(TARGET_PREFIX), Str.split(WILDCARD));
  return Predicate.and(
    Str.startsWith(Arr.headNonEmpty(parts)),
    Str.endsWith(Arr.lastNonEmpty(parts)),
  );
};

const wildcardsIn = ({ manifest, files }: Contents): readonly string[] => {
  const code = pipe(files, Arr.filter(isCode));
  const reachesCode = (target: string): boolean => pipe(code, Arr.some(isMatchedBy(target)));
  return pipe(
    Option.liftPredicate(manifest["exports"], Predicate.isReadonlyObject),
    Option.map(
      Rec.filter(
        (held, subpath) =>
          Str.includes(WILDCARD)(subpath) && pipe(stringsIn(held), Arr.some(reachesCode)),
      ),
    ),
    Option.map(Rec.keys),
    Option.getOrElse(() => []),
  );
};

const offersNothingIn = ({ manifest, files }: Contents): boolean => {
  const namesEntry = pipe(
    ENTRY_FIELDS,
    Arr.some((field) => Rec.has(manifest, field)),
  );
  const isLibrary = !Rec.has(manifest, "bin") && pipe(files, Arr.some(isCode));
  return !namesEntry && !isLibrary;
};

/** @internal */
export const entryPointsOf = (contents: Contents): EntryPoints => ({
  withoutCode: withoutCodeIn(contents),
  wildcards: wildcardsIn(contents),
  offersNothing: offersNothingIn(contents),
});
