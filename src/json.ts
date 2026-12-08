import type { Option } from "effect";
import { Schema } from "effect";

/** Schema that decodes text as JSON of any shape. */
const JsonText = Schema.fromJsonString(Schema.Unknown);

/** Parses text as JSON, yielding nothing when it is not valid. */
export const parseJson: (text: string) => Option.Option<unknown> = Schema.decodeOption(JsonText);
