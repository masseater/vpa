import { layer } from "@effect/vitest";
import { deepStrictEqual } from "@effect/vitest/utils";
import { toJson } from "@r_masseater/node-repo/text";
import { Effect, Layer, Option, Array as Arr, pipe } from "effect";
import { ModuleResolutionKind } from "tsrs/sync";

import { Package } from "#attw-upstream/index.js";

import { exportOf } from "./binder-symbols.ts";
import type { BoundSymbol } from "./binder-symbols.ts";
import { bindSourceFile, bindingOf } from "./binder.ts";
import { createCompilerHostWrapperWith } from "./compiler-hosts.ts";

/**
 * Entry file of the fake package whose functions carry expando members.
 * @hime5 vite-plus-adopt.test.checker-symbols.entry
 */
const ENTRY = "/node_modules/sizes/index.ts";

/** Fake package with functions that get callable and plain members assigned after declaration. */
const sizesPackage = (): Package =>
  new Package(
    {
      "/node_modules/sizes/package.json": toJson({ name: "sizes", version: "1.0.0" }),
      [ENTRY]: pipe(
        [
          "export function measure(width: number): number {",
          "  return width;",
          "}",
          "measure.unit = (value: number): string => String(value) + 'px';",
          "measure.scale = 2;",
          "export const describe = (): string => 'size';",
          "describe.label = 'label';",
        ],
        Arr.join("\n"),
      ),
    },
    "sizes",
    "1.0.0",
  );

/** Program the compiler host wrapper builds for the fake package. */
type SizesProgram = ReturnType<
  ReturnType<typeof createCompilerHostWrapperWith>["createAuxiliaryProgram"]
>;

/**
 * Binds the entry file and finds a member assigned onto an exported function, failing when it is
 * not bound.
 */
const expandoMember = (program: SizesProgram, owner: string, name: string): BoundSymbol => {
  const member = Arr.findFirst(program.getSourceFiles(), (file) => file.fileName === ENTRY).pipe(
    Option.flatMap((file) => {
      bindSourceFile(file.sourceFile);
      return bindingOf(file.sourceFile);
    }),
    Option.flatMap((binding) => Option.fromNullishOr(binding.symbol)),
    Option.flatMap((file) => exportOf(file, owner)),
    Option.flatMap((function_) => exportOf(function_, name)),
  );
  return Option.getOrThrowWith(member, () => new Error(`${owner}.${name} was not bound`));
};

/**
 * Checks that the checker gives each expando member its own type, callable only for the
 * function-valued one.
 * @hime5 vite-plus-adopt.test.checker-symbols.finds-expando-members
 */
const findsExpandoMembersByName = Effect.sync(() => {
  const program = createCompilerHostWrapperWith(
    sizesPackage(),
    ModuleResolutionKind.Node16,
    "",
  ).createAuxiliaryProgram([ENTRY]);
  const checker = program.getTypeChecker();
  const members = [
    ["measure", "unit"],
    ["measure", "scale"],
    ["describe", "label"],
  ] as const;
  deepStrictEqual(
    pipe(
      members,
      Arr.map(([owner, name]) =>
        checker.typeHasCallOrConstructSignatures(
          checker.getTypeOfSymbol(expandoMember(program, owner, name)),
        ),
      ),
    ),
    [true, false, false],
  );
});

layer(Layer.empty)("expando members of TypeScript functions", (it) => {
  it.effect(
    "are found in the checker by the position of their name",
    () => findsExpandoMembersByName,
  );
});
