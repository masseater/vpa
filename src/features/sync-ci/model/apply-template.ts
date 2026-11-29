import { Array as Arr, Option, String as Str, pipe } from "effect";
import { isMap, isNode, parseDocument } from "yaml";
import type { Pair, Range } from "yaml";

import type { TemplateWorkflow } from "./template-workflows.ts";
import { applyEdits, lineStart, scalarText } from "./yaml-nodes.ts";
import type { Edit } from "./yaml-nodes.ts";

const LAST_NEWLINE = /\n?$/u;
const NEWLINE = "\n";

interface Span {
  readonly start: number;
  readonly end: number;
}

/** @internal */
export interface Workflow {
  readonly templates: readonly TemplateWorkflow[];
  readonly name: string;
  readonly source: string;
}

const rangeOf = (node: unknown): Option.Option<Range> =>
  pipe(
    Option.liftPredicate(node, isNode),
    Option.flatMapNullishOr(({ range }) => range),
  );

const jobNamed = (source: string, name: string): Option.Option<Pair> =>
  pipe(
    Option.liftPredicate(parseDocument(source).get("jobs", true), isMap),
    Option.flatMap(({ items }) => Arr.findFirst(items, ({ key }) => scalarText(key) === name)),
  );

const jobSpan = (source: string, name: string): Option.Option<Span> =>
  pipe(
    jobNamed(source, name),
    Option.flatMap(({ key, value }) =>
      Option.all({
        start: Option.map(rangeOf(key), ([offset]) => lineStart({ source, offset })),
        end: Option.map(rangeOf(value), ([, end]) => end),
      }),
    ),
  );

const ownJobEdit =
  (template: string, existing: string) =>
  (name: string): Option.Option<Edit> =>
    pipe(
      Option.all({ into: jobSpan(template, name), from: jobSpan(existing, name) }),
      Option.map(({ into, from }) => ({
        start: into.start,
        end: into.end,
        text: pipe(existing, Str.slice(from.start, from.end), Str.replace(LAST_NEWLINE, NEWLINE)),
      })),
    );

const applied = (template: TemplateWorkflow, existing: string): string => {
  const edits = pipe(
    template.ownJobs,
    Arr.map(ownJobEdit(template.source, existing)),
    Arr.getSomes,
  );
  return applyEdits({ source: template.source, edits });
};

/** @internal */
export const fromTemplate = ({ templates, name, source }: Workflow): string =>
  pipe(
    templates,
    Arr.findFirst((template) => template.name === name),
    Option.match({
      onNone: () => source,
      onSome: (template) => applied(template, source),
    }),
  );
