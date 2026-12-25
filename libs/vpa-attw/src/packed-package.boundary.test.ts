import { layer as nodeLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { assertInclude } from "@effect/vitest/utils";
import { Effect } from "effect";

import { checkedTarball } from "./packed-package.ts";

/** @hime5 vpa-attw.test.packed-package.refuses-other-bytes */
const refusesOtherBytes = Effect.gen(function* refusesOtherBytes() {
  const { message } = yield* Effect.flip(checkedTarball(new TextEncoder().encode("no tarball")));
  assertInclude(message, "attw failed: ");
});

layer(nodeLayer)("checkedTarball", (it) => {
  it.effect("fails on bytes that are no tarball", () => refusesOtherBytes);
});
