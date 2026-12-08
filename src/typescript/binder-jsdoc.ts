import { Array as Arr, Predicate, pipe, Function as Fn } from "effect";
import type { JSDocCallbackTag, JSDocTag, JSDocTypedefTag, Node } from "tsrs/ast";
import { isIdentifier, isJSDoc, isJSDocCallbackTag, isJSDocTypedefTag } from "tsrs/ast/is";
import { SymbolFlags } from "tsrs/sync";

import { declareBlockScoped } from "./binder-declarations.ts";
import type { FileBinding, SymbolFlagPair } from "./binder-declarations.ts";
import { blockScopeIsFile, containerIsFile } from "./binder-scopes.ts";

/**
 * Argument count at which the JSDoc type alias binder is called data-first rather than curried.
 * @hime5 vite-plus-adopt.binder-jsdoc.data-first-arity
 */
const DATA_FIRST_ARITY = 2;

/** A JSDoc tag that declares a type alias in JavaScript, either a typedef or a callback. */
type TypeAliasTag = JSDocCallbackTag | JSDocTypedefTag;

/** A type-alias JSDoc tag together with the node whose comment holds it. */
interface TypeAliasTagSite {
  readonly tag: TypeAliasTag;
  readonly host: Node;
}

/**
 * Symbol flags a JSDoc type alias is declared with and the flags it may not share a name with.
 * @hime5 vite-plus-adopt.binder-jsdoc.type-alias-flags
 */
const TYPE_ALIAS: SymbolFlagPair = {
  includes: SymbolFlags.TypeAlias,
  excludes: SymbolFlags.TypeAliasExcludes,
};

/**
 * Stand-in for a JSDoc comment that carries no tags.
 * @hime5 vite-plus-adopt.binder-jsdoc.no-tags
 */
const NO_TAGS: readonly JSDocTag[] = [];

/** Tells whether a JSDoc tag declares a type alias. */
const isTypeAliasTag = (tag: JSDocTag): tag is TypeAliasTag =>
  isJSDocTypedefTag(tag) || isJSDocCallbackTag(tag);

/** Collects the typedef and callback tags from the JSDoc comments attached to a node. */
const typeAliasTagsOf = (host: Node): readonly TypeAliasTag[] =>
  pipe(
    host.jsDoc ?? [],
    Arr.filter(isJSDoc),
    Arr.flatMap((doc) => pipe(doc.tags ?? NO_TAGS, Arr.filter(isTypeAliasTag))),
  );

/** Gathers the type-alias tags of many nodes, counting a tag shared by several nodes only once. */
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

/**
 * Tells whether a tag names a type alias that belongs to the file's own scope rather than a nested
 * one.
 */
const declaresFileTypeAlias = (site: TypeAliasTagSite): boolean =>
  Predicate.isNotUndefined(site.tag.name) &&
  isIdentifier(site.tag.name) &&
  containerIsFile(site.host) &&
  blockScopeIsFile(site.host);

/**
 * Declares the file-level JSDoc typedefs and callbacks as type aliases in a file's binding, as
 * TypeScript does for JavaScript.
 */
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
