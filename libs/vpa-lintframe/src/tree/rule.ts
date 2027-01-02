import type { Schema } from "effect";

import type { Fix, KindTable, NodeIn, NodeOf, TreeLanguage, TypeIn } from "#/languages/index.ts";
import type { Fields, RuleMeta } from "#/settings/index.ts";
import type { Finding } from "#/tool-types.ts";

import type { SourceCode, Span, VisitKey } from "./document.ts";
import type { TreeFile } from "./reader.ts";

/** @hime5 vpa-lintframe.tree.rule.fixer */
export interface Fixer {
  readonly insertTextBefore: (span: Span, text: string) => Fix;
  readonly insertTextAfter: (span: Span, text: string) => Fix;
  readonly replaceText: (span: Span, text: string) => Fix;
  readonly remove: (span: Span) => Fix;
}

/** @hime5 vpa-lintframe.tree.rule.report */
export interface Report {
  readonly message: string;
  readonly node?: Span;
  readonly fix?: (fixer: Fixer) => Fix;
}

export interface OpenFile<Table extends KindTable> {
  readonly filename: string;
  readonly sourceCode: SourceCode<Table>;
}

export interface RuleContext<Table extends KindTable, Options> extends OpenFile<Table> {
  readonly options: Options;
  readonly filesIn: (globs: readonly string[]) => readonly OpenFile<Table>[];
  readonly report: (report: Report) => void;
}

export type VisitedBy<Table extends KindTable, Key extends VisitKey<Table>> =
  string extends TypeIn<Table>
    ? NodeIn<Table>
    : Key extends `${infer Type extends TypeIn<Table>}:exit`
      ? NodeOf<Table, Type>
      : NodeOf<Table, Extract<Key, TypeIn<Table>>>;

export type Visitors<Table extends KindTable> = {
  readonly [Key in VisitKey<Table>]?: (node: VisitedBy<Table, Key>) => void;
};

/** @hime5 vpa-lintframe.tree.rule.around */
export interface Around {
  readonly before?: () => unknown;
  readonly after?: () => void;
}

export interface WrittenRule<Table extends KindTable, Own extends Fields> extends RuleMeta {
  readonly language: TreeLanguage<Table> | readonly TreeLanguage<Table>[];
  readonly options?: Schema.Struct<Own>;
  readonly createOnce: (
    context: RuleContext<Table, Schema.Struct.Type<Own>>,
  ) => Visitors<Table> & Around;
}

/** @hime5 vpa-lintframe.tree.rule.run */
export interface Run {
  readonly id: string;
  readonly file: TreeFile;
  readonly filesIn: (globs: readonly string[]) => readonly TreeFile[];
  readonly placeFixes: (written: string, fixes: readonly Fix[]) => readonly Fix[];
}

/**
 * @hime5 vpa-lintframe.tree.rule.tree-rule
 * @stability experimental
 */
export interface TreeRule extends RuleMeta {
  readonly languages: readonly TreeLanguage[];
  readonly start: (options: never) => (run: Run) => readonly Finding[];
}
