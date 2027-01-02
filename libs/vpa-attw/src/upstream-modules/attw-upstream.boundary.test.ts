import { expect, it } from "@effect/vitest";
import { Array as Arr, Effect, String as Str, pipe } from "effect";
import { build } from "vite-plus";

import { ATTW_LIB, attwUpstream } from "./index.ts";

/** @hime5 vpa-attw.test.upstream-modules.read-modules */
const readModules = Effect.suspend(() => {
  const read = new Set<string>();
  const remembering = {
    name: "remember-modules",
    moduleParsed: ({ id }: { readonly id: string }): void => {
      read.add(id);
    },
  };
  return Effect.promise(() =>
    build({
      configFile: false,
      logLevel: "silent",
      plugins: [attwUpstream, remembering],
      ssr: { noExternal: true },
      build: { write: false, ssr: true, rolldownOptions: { input: `${ATTW_LIB}index.js` } },
    }),
  ).pipe(Effect.map(() => Arr.fromIterable(read)));
});

const readFrom = (ids: readonly string[], part: string): readonly string[] =>
  pipe(ids, Arr.filter(Str.includes(part)));

it.effect("the bundled attw reads the typescript of this package, not its own", () =>
  Effect.gen(function* readsOurTypeScript() {
    const ids = yield* readModules;

    expect(readFrom(ids, "/src/upstream-modules/typescript/index.ts")).not.toStrictEqual([]);
    expect(readFrom(ids, "/internal/multiCompilerHost.js")).toStrictEqual([]);
    expect(readFrom(ids, "/node_modules/typescript/")).toStrictEqual([]);
  }),
);
