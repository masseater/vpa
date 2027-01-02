/**
 * @hime5 vpa-dependencies.operating-system.os
 * @internal
 */
export const OS = { linux: "linux", darwin: "darwin", win32: "win32" } as const;

/** @internal */
export type Os = keyof typeof OS;
