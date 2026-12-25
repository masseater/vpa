import { String as Str } from "effect";

/** @hime5 vpa.installed.packages */
const PACKAGES = "/node_modules/";

/** @internal */
export const isInstalled = (url: string): boolean => Str.includes(PACKAGES)(url);
