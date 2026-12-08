import { Array as Arr, Predicate, pipe, Function as Fn } from "effect";
import type { JSDocCallbackTag, JSDocTag, JSDocTypedefTag, Node } from "tsrs/ast";
import { isIdentifier, isJSDoc, isJSDocCallbackTag, isJSDocTypedefTag } from "tsrs/ast/is";
import { SymbolFlags } from "tsrs/sync";

import { declareBlockScoped } from "./binder-declarations.ts";
import type { FileBinding, SymbolFlagPair } from "./binder-declarations.ts";
import { blockScopeIsFile, containerIsFile } from "./binder-scopes.ts";

/** @hime5 vite-plus-adopt.binder-jsdoc.data-first-arity Argument count at which the JSDoc type alias binder is called data-first rather than curried. */
const DATA_FIRST_ARITY = 2;

type TypeAliasTag = JSDocCallbackTag | JSDocTypedefTag;

interface TypeAliasTagSite {
  readonly tag: TypeAliasTag;
  readonly host: Node;
}

/** @hime5 vite-plus-adopt.binder-jsdoc.type-alias-flags Symbol flags a JSDoc type alias is declared with and the flags it may not share a name with. */
const TYPE_ALIAS: SymbolFlagPair = {
  includes: SymbolFlags.TypeAlias,
  excludes: SymbolFlags.TypeAliasExcludes,
};

/** @hime5 vite-plus-adopt.binder-jsdoc.no-tags Stand-in for a JSDoc comment that carries no tags. */
const NO_TAGS: readonly JSDocTag[] = [];

const isTypeAliasTag = (tag: JSDocTag): tag is TypeAliasTag =>
  isJSDocTypedefTag(tag) || isJSDocCallbackTag(tag);

const typeAliasTagsOf = (host: Node): readonly TypeAliasTag[] =>
  pipe(
    host.jsDoc ?? [],
    Arr.filter(isJSDoc),
    Arr.flatMap((doc) => pipe(doc.tags ?? NO_TAGS, Arr.filter(isTypeAliasTag))),
  );

const typeAliasTagSites = (hosts: readonly Node[]): readonly TypeAliasTagSite[] =>
  Arr.dedupeWith(
    pipe(
      hosts,
      Arr.flatMap((host) =>
        pipe(
          typeAliasTagsOf(host),
          Arr.map((tag) => ({ tag, host })),
        ),
      ),
    ),
    (left, right) => left.tag.pos === right.tag.pos,
  );

const declaresFileTypeAlias = (site: TypeAliasTagSite): boolean =>
  Predicate.isNotUndefined(site.tag.name) &&
  isIdentifier(site.tag.name) &&
  containerIsFile(site.host) &&
  blockScopeIsFile(site.host);

export const bindJSDocTypeAliases: {
  (hosts: readonly Node[]): (binding: FileBinding) => void;
  (binding: FileBinding, hosts: readonly Node[]): void;
} = Fn.dual(DATA_FIRST_ARITY, (binding: FileBinding, hosts: readonly Node[]): void => {
  for (const site of typeAliasTagSites(hosts)) {
    if (declaresFileTypeAlias(site)) {
      declareBlockScoped(binding, site.tag, TYPE_ALIAS);
    }
  }
});
