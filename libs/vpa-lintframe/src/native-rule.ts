import type { checkNative } from "./addon/index.ts";

/** @internal */
export type NativeRule = Parameters<ReturnType<typeof checkNative>>[0][number]["rule"];
