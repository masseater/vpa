import type { Option } from "effect";
import { Schema } from "effect";

const JsonText = Schema.fromJsonString(Schema.Unknown);

export const parseJson: (text: string) => Option.Option<unknown> = Schema.decodeOption(JsonText);
