/** @hime5 vpa-presets.test.ways */
export const WAYS = ["direct", "except", "local"] as const;

export type Way = (typeof WAYS)[number];
