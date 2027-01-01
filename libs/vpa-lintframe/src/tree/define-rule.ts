import { checksFailed } from "@r_masseater/vpa";
import { Array as Arr, Option, Predicate, String as Str, pipe } from "effect";
import type { Schema } from "effect";

import { languageKey } from "#/languages/index.ts";
import type { Fix, KindTable, TreeLanguage } from "#/languages/index.ts";
import type { Fields } from "#/settings/index.ts";
import type { Finding } from "#/tool-types.ts";

import type { Document, Handler, Span } from "./document.ts";
import type {
  Around,
  Fixer,
  OpenFile,
  Report,
  RuleContext,
  Run,
  TreeRule,
  WrittenRule,
} from "./rule.ts";

/** @hime5 vpa-lintframe.tree.define-rule.start */
const START: Span = { start: 0, end: 0 };

/** @hime5 vpa-lintframe.tree.define-rule.fixer */
const FIXER: Fixer = {
  insertTextBefore: ({ start }, text) => ({ start, end: start, text }),
  insertTextAfter: ({ end }, text) => ({ start: end, end, text }),
  replaceText: ({ start, end }, text) => ({ start, end, text }),
  remove: ({ start, end }) => ({ start, end, text: "" }),
};

interface Looking<Table extends KindTable> {
  readonly run: Run;
  readonly document: Document<Table>;
  readonly add: (report: Report) => void;
}

type ReadAs<Table extends KindTable> = (document: unknown) => document is Document<Table>;

const readAs = <Table extends KindTable>(
  languages: readonly TreeLanguage<Table>[],
): ReadAs<Table> => {
  const keys = new Set(pipe(languages, Arr.map(languageKey)));
  return (document): document is Document<Table> =>
    Predicate.hasProperty(document, "key") &&
    Predicate.isString(document.key) &&
    keys.has(document.key);
};

const isHandler = <Table extends KindTable>(value: unknown): value is Handler<Table> =>
  Predicate.isFunction(value);

const handlersIn =
  <Table extends KindTable>(visitors: Readonly<Record<string, unknown>>) =>
  (key: string): readonly Handler<Table>[] =>
    pipe(Arr.of(visitors[key]), Arr.filter(isHandler<Table>));

interface ContextSource<Table extends KindTable, Options> {
  readonly looking: () => Looking<Table>;
  readonly isRead: ReadAs<Table>;
  readonly options: Options;
}

const contextOf = <Table extends KindTable, Options>({
  looking,
  isRead,
  options,
}: ContextSource<Table, Options>): RuleContext<Table, Options> => ({
  options,
  get filename(): string {
    return looking().run.file.path;
  },
  get sourceCode(): Document<Table>["source"] {
    return looking().document.source;
  },
  filesIn: (globs): readonly OpenFile<Table>[] =>
    pipe(
      looking().run.filesIn(globs),
      Arr.flatMap(({ path, document }) =>
        pipe(
          document,
          Option.filter(isRead),
          Option.map(({ source }) => ({ filename: path, sourceCode: source })),
          Option.toArray,
        ),
      ),
    ),
  report: (report): void => {
    looking().add(report);
  },
});

const placedIn = (
  { file, placeFixes }: Run,
  fixes: readonly Option.Option<Fix>[],
): readonly Option.Option<Fix>[] => {
  const placed = Arr.match(Arr.getSomes(fixes), {
    onEmpty: () => new Map<Fix, Fix>(),
    onNonEmpty: (given) => new Map(Arr.zip(given, placeFixes(file.written, given))),
  });
  return pipe(fixes, Arr.map(Option.flatMapNullishOr((fix) => placed.get(fix))));
};

const fixOf = ({ fix }: Report): Option.Option<Fix> =>
  pipe(
    Option.fromUndefinedOr(fix),
    Option.map((make) => make(FIXER)),
  );

const findingsOf = <Table extends KindTable>(
  { run, document: { source } }: Looking<Table>,
  reported: readonly Report[],
): readonly Finding[] => {
  const fixes = pipe(reported, Arr.map(fixOf));
  return pipe(
    Arr.zip(reported, placedIn(run, fixes)),
    Arr.map(([{ message, node = START }, fix]): Finding => {
      const { line, column } = source.positionOf(node.start);
      const shown = pipe(source.getText(node), Str.split("\n"), Arr.headNonEmpty);
      return {
        file: run.file.path,
        line,
        column,
        length: shown.length,
        rule: run.id,
        message,
        fix: Option.getOrUndefined(fix),
      };
    }),
  );
};

const proceed = (): boolean => true;

const lookThrough = <Table extends KindTable>(
  { document }: Looking<Table>,
  { before = proceed, after = proceed, ...visitors }: Readonly<Record<string, unknown>> & Around,
): void => {
  if (before() !== false) {
    document.walk(handlersIn<Table>(visitors));
    after();
  }
};

const outsideOfFile = (): Error =>
  checksFailed(
    "createOnce の中で使える context は options だけ。ほかは、節を受け取る関数の中で context から読む",
  );

const startOf =
  <Table extends KindTable, Own extends Fields>(
    createOnce: WrittenRule<Table, Own>["createOnce"],
    isRead: ReadAs<Table>,
  ) =>
  (options: Schema.Struct.Type<Own>): ReturnType<TreeRule["start"]> => {
    const files: Looking<Table>[] = [];
    const looking = (): Looking<Table> =>
      pipe(Arr.last(files), Option.getOrThrowWith(outsideOfFile));
    const created = createOnce(contextOf({ looking, isRead, options }));
    const look = (run: Run, document: Document<Table>): readonly Finding[] => {
      const reported: Report[] = [];
      const now: Looking<Table> = {
        run,
        document,
        add: (report) => {
          reported.push(report);
        },
      };
      files.push(now);
      lookThrough(now, created);
      files.pop();
      return findingsOf(now, reported);
    };
    return (run: Run) =>
      pipe(
        run.file.document,
        Option.filter(isRead),
        Option.match({ onNone: () => [], onSome: (document) => look(run, document) }),
      );
  };

/** @stability experimental */
export const defineRule = <Table extends KindTable, Own extends Fields = Fields>({
  meta,
  createOnce,
  language,
  ...declared
}: WrittenRule<Table, Own>): TreeRule => {
  const languages = Arr.ensure(language);
  const extensions = pipe(
    languages,
    Arr.flatMap((one) => one.extensions),
    Arr.dedupe,
  );
  return {
    ...declared,
    meta: { ...meta, extensions },
    languages,
    start: startOf(createOnce, readAs(languages)),
  };
};
