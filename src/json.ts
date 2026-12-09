import type { Option } from "effect";
import { Schema } from "effect";

/** @hime5 vite-plus-adopt.json.json-text */
const JsonText = Schema.fromJsonString(Schema.Unknown);

export const parseJson: (text: string) => Option.Option<unknown> = Schema.decodeOption(JsonText);
