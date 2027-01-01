import type { defineLinter } from "@r_masseater/vpa-lintframe";
import type { Schema } from "effect";

import type { Fix, Languages } from "#/read-trees/index.ts";
import type { NodeIn, NodeOf, Position, Span, TypeIn, VisitKey } from "#/tree/index.ts";

type RuleMeta = Parameters<ReturnType<typeof defineLinter>["defineRule"]>[0];

export type OptionFields = NonNullable<RuleMeta["options"]>["fields"];

/** @hime5 vpa-treelint.rule.report */
export interface Report {
  readonly message: string;
  readonly node?: Span;
  readonly fix?: Fix;
}

export interface OpenFile<Data> {
  readonly filename: string;
  readonly text: string;
  readonly frontMatter: string;
  readonly root: NodeIn<Data>;
  readonly textOf: (span: Span) => string;
  readonly positionOf: (offset: number) => Position;
}

export interface RuleContext<Data, Options> extends OpenFile<Data> {
  readonly options: Options;
  readonly filesIn: (globs: readonly string[]) => readonly OpenFile<Data>[];
  readonly report: (report: Report) => void;
}

export type VisitedBy<
  Data,
  Key extends VisitKey<Data>,
> = Key extends `${infer Type extends TypeIn<Data>}:exit`
  ? NodeOf<Data, Type>
  : NodeOf<Data, Extract<Key, TypeIn<Data>>>;

export type Visitors<Data> = {
  readonly [Key in VisitKey<Data>]?: (node: VisitedBy<Data, Key>) => void;
};

export interface RuleReading<Reads extends keyof Languages> extends RuleMeta {
  readonly reads: Reads;
  readonly create: (context: RuleContext<Languages[Reads], never>) => Visitors<Languages[Reads]>;
}

/** @hime5 vpa-treelint.rule.rule */
export type Rule = { readonly [Reads in keyof Languages]: RuleReading<Reads> }[keyof Languages];

export interface WrittenRule<
  Reads extends keyof Languages,
  Own extends OptionFields,
> extends RuleMeta {
  readonly reads: Reads;
  readonly options?: Schema.Struct<Own>;
  readonly create: (
    context: RuleContext<Languages[Reads], Schema.Struct.Type<Own>>,
  ) => Visitors<Languages[Reads]>;
}
