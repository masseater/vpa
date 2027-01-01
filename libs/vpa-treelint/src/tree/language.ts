import type { TreeView } from "./view.ts";

/** @hime5 vpa-treelint.language.no-data */
export type NoData = Readonly<Record<string, never>>;

export type TypeIn<Data> = keyof Data & string;

interface NodeAs<Data, Type extends TypeIn<Data>> {
  readonly type: Type;
  readonly id: number;
  readonly start: number;
  readonly end: number;
  readonly parent: NodeIn<Data> | undefined;
  readonly children: readonly NodeIn<Data>[];
  readonly data: Data[Type];
}

export type NodeOf<Data, Type extends TypeIn<Data>> = {
  readonly [Each in Type]: NodeAs<Data, Each>;
}[Type];

export type NodeIn<Data> = NodeOf<Data, TypeIn<Data>>;

export interface Fields<Data> {
  readonly view: TreeView;
  readonly first: number;
  readonly second: number;
  readonly source: () => string;
  readonly nodeAt: (id: number) => NodeIn<Data>;
}

export interface TreeLanguage<Data> {
  readonly dataOf: {
    readonly [Type in TypeIn<Data>]: (fields: Fields<Data>) => Data[Type];
  };
}
