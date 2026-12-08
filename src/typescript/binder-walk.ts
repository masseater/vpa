import { Array as Arr, Predicate, pipe } from "effect";
import type { Node } from "tsrs/ast";
import { isBindingElement, isVariableDeclaration } from "tsrs/ast/is";

import type { FileBinding, Scope } from "./binder-declarations.ts";
import { bindExpression } from "./binder-expressions.ts";
import { DECLARATION_BINDERS } from "./binder-nodes.ts";
import { isBlockScopeContainer, isContainer } from "./binder-scopes.ts";
import { bindVariable, isReparsed } from "./binder-variables.ts";

/** A node waiting to be bound together with the scope it sits in. */
interface Frame {
  readonly node: Node;
  readonly scope: Scope;
}

/**
 * Scope of the nodes directly under a source file, where both the container and the block are the
 * file.
 * @hime5 vite-plus-adopt.binder-walk.file-scope
 */
const FILE_SCOPE: Scope = { containerIsFile: true, blockIsFile: true };

/**
 * Scope of nodes inside a function, class or other container, where declarations no longer reach
 * the file.
 * @hime5 vite-plus-adopt.binder-walk.nested-container-scope
 */
const NESTED_CONTAINER_SCOPE: Scope = { containerIsFile: false, blockIsFile: false };

/** Works out the scope a node's children sit in from the node and its own scope. */
const childScope = (node: Node, scope: Scope): Scope => {
  if (isContainer(node)) {
    return NESTED_CONTAINER_SCOPE;
  }
  if (isBlockScopeContainer(node)) {
    return { containerIsFile: scope.containerIsFile, blockIsFile: false };
  }
  return scope;
};

/** Lists a node's children in reverse so popping them from a stack visits them in source order. */
const childFramesInReverse = (node: Node, scope: Scope): readonly Frame[] => {
  const frames: Frame[] = [];
  node.forEachChild((next) => {
    frames.push({ node: next, scope });
  });
  return Arr.reverse(frames);
};

/**
 * Binds one node, as a variable, through the binder registered for its kind, or as an expression.
 */
const bindNode = (binding: FileBinding, node: Node, scope: Scope): void => {
  if (isVariableDeclaration(node) || isBindingElement(node)) {
    bindVariable(binding, node, scope);
    return;
  }
  const binder = DECLARATION_BINDERS.get(node.kind);
  if (Predicate.isNotUndefined(binder)) {
    binder(binding, node, scope);
    return;
  }
  bindExpression(binding, node, scope);
};

/** Binds a node and returns its children to visit next, skipping nodes the parser reparsed. */
const bindFrame = (binding: FileBinding, frame: Frame): readonly Frame[] => {
  if (isReparsed(frame.node)) {
    return [];
  }
  bindNode(binding, frame.node, frame.scope);
  return childFramesInReverse(frame.node, childScope(frame.node, frame.scope));
};

/** Binds every node of a file depth-first without recursion and returns the nodes visited. */
export const bindFileNodes = (binding: FileBinding): readonly Node[] => {
  const bound: Node[] = [];
  const stack: Frame[] = [...childFramesInReverse(binding.file, FILE_SCOPE)];
  let frame = stack.pop();
  while (Predicate.isNotUndefined(frame)) {
    bound.push(frame.node);
    stack.push(...bindFrame(binding, frame));
    frame = stack.pop();
  }
  return pipe(
    bound,
    Arr.filter((node) => !isReparsed(node)),
  );
};
