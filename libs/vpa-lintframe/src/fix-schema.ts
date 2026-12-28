import { Schema } from "effect";

/**
 * @hime5 vpa-lintframe.fix-schema.fix
 * @internal
 */
export const FixSchema = Schema.Struct({
  start: Schema.Finite,
  end: Schema.Finite,
  text: Schema.String,
});
