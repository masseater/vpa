/** @hime5 vpa-lintframe.languages.value-type */
export type ValueType = "number" | "flag" | "text" | "node" | readonly string[];

/** @hime5 vpa-lintframe.languages.declared-value */
export type DeclaredValue = ValueType | { readonly optional: ValueType };

/** @hime5 vpa-lintframe.languages.kind-table */
export type KindTable = Readonly<Record<string, Readonly<Record<string, DeclaredValue>>>>;

export type TypeIn<Table> = keyof Table & string;

type Plain<Table extends KindTable, Given> = Given extends "number"
  ? number
  : Given extends "flag"
    ? boolean
    : Given extends "text"
      ? string
      : Given extends "node"
        ? NodeIn<Table>
        : Given extends readonly (infer Choice)[]
          ? Choice
          : never;

type ValueOf<Table extends KindTable, Given> = Given extends { readonly optional: infer Held }
  ? Plain<Table, Held> | undefined
  : Plain<Table, Given>;

interface NodeAs<Table extends KindTable, Type extends TypeIn<Table>> {
  readonly type: Type;
  readonly id: number;
  readonly start: number;
  readonly end: number;
  readonly parent: NodeIn<Table> | undefined;
  readonly children: readonly NodeIn<Table>[];
  readonly data: { readonly [Name in keyof Table[Type]]: ValueOf<Table, Table[Type][Name]> };
}

export type NodeOf<Table extends KindTable, Type extends TypeIn<Table>> = {
  readonly [Each in Type]: NodeAs<Table, Each>;
}[Type];

export type NodeIn<Table extends KindTable> = NodeOf<Table, TypeIn<Table>>;
