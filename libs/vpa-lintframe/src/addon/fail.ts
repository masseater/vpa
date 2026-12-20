/** @hime5 vpa-lintframe.addon.fail-with */
export type FailWith<Failure> = (message: string) => (cause: unknown) => Failure;
