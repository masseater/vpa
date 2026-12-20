/** @hime5 vpa-attw.binder-symbol-table.named */
export interface Named {
  readonly escapedName: string;
}

export class SymbolTable<Entry extends Named> {
  readonly #entries = new Map<string, Entry>();

  public get entries(): ReadonlyMap<string, Entry> {
    return this.#entries;
  }

  public readonly add = (symbol: Entry): void => {
    this.#entries.set(symbol.escapedName, symbol);
  };
}
