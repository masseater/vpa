import { Schema } from "effect";

/**
 * @hime5 vpa-lintframe.fix-schema.fix
 * @internal
 */
export const FixSchema = Schema.Struct({
  range: Schema.Tuple([Schema.Finite, Schema.Finite]),
  text: Schema.String,
});
