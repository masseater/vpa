import { layerDigest } from "@effect/platform-node-shared/NodeCrypto";
import { Context, Effect, Layer } from "effect";
import { Digest } from "effect/crypto";

/** @hime5 vpa-lintframe.node-digest */
const nodeDigest = Layer.build(layerDigest).pipe(
  Effect.map(Context.get(Digest.Digest)),
  Effect.scoped,
);

/** @internal */
export const digesting = <Success, Failure, Services>(
  work: Effect.Effect<Success, Failure, Services>,
): Effect.Effect<Success, Failure, Exclude<Services, Digest.Digest>> =>
  Effect.provideServiceEffect(work, Digest.Digest, nodeDigest);
