import { Array as Arr, String as Str, pipe } from "effect";

/** @hime5 vpa-commitlint.commit-log.field-separator */
const FIELD = "\u001F";

/** @hime5 vpa-commitlint.commit-log.record-end */
const RECORD_END = "\0";

/** @hime5 vpa-commitlint.commit-log.subject-end */
const SUBJECT_END = "\n";

/**
 * @hime5 vpa-commitlint.commit-log.format
 * @internal
 */
export const LOG_FORMAT = "%h%x1f%P%x1f%B";

/**
 * @hime5 vpa-commitlint.commit-log.commit-text
 * @internal
 */
export interface CommitText {
  readonly source: string;
  readonly message: string;
}

/**
 * @hime5 vpa-commitlint.commit-log.commit
 * @internal
 */
export interface Commit extends CommitText {
  readonly hasParents: boolean;
}

const commitOf = (record: string): Commit => {
  const [name, parents = "", ...parts] = Str.split(record, FIELD);
  const message = Arr.join(parts, FIELD);
  const [subject] = Str.split(message, SUBJECT_END);
  return { source: `${name} ${subject}`, message, hasParents: Str.isNonEmpty(parents) };
};

/** @internal */
export const commitsIn = (log: string): readonly Commit[] =>
  pipe(Str.split(log, RECORD_END), Arr.filter(Str.isNonEmpty), Arr.map(commitOf));
