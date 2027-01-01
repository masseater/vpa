import { layer as nodeLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { strictEqual } from "@effect/vitest/utils";
import { run } from "@r_masseater/node-repo/process";
import { Effect } from "effect";

/** @hime5 vpa-textlint.test.index.load-entry */
const LOAD_ENTRY = `
import { registerHooks } from "node:module";
import "@r_masseater/vpa";
const loaded = [];
registerHooks({
  load: (url, context, nextLoad) => {
    loaded.push(url.split("/").at(-1));
    return nextLoad(url, context);
  },
});
await import(process.argv[1]);
process.stdout.write(loaded.sort().join(" "));
`;

/** @hime5 vpa-textlint.test.index.loads-no-check */
const loadsNoCheck = Effect.gen(function* loadsNoCheck() {
  const loaded = yield* run(
    "node",
    ["--input-type=module", "--eval", LOAD_ENTRY, import.meta.resolve("./index.ts")],
    { cwd: "." },
  );
  strictEqual(loaded, "index.ts package.json settings.ts textlint-tool.ts");
});

layer(nodeLayer)("vpa-textlint", (it) => {
  it.effect("loads its settings alone until a check runs", () => loadsNoCheck);
});
