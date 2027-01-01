import { AsyncLocalStorage } from "node:async_hooks";

import { Option, pipe } from "effect";

/** @hime5 vpa.requested-key.request */
interface Request {
  readonly key: Option.Option<string>;
}

declare global {
  var vpaRequests: AsyncLocalStorage<Request> | undefined;
}

const requests = (): AsyncLocalStorage<Request> => {
  globalThis.vpaRequests ??= new AsyncLocalStorage<Request>();
  return globalThis.vpaRequests;
};

/** @internal */
export const requesting = <Value>(key: Option.Option<string>, load: () => Value): Value =>
  requests().run({ key }, load);

/** @stability experimental */
export const requestedKey = (): Option.Option<string> =>
  pipe(
    Option.fromUndefinedOr(requests().getStore()),
    Option.flatMap(({ key }) => key),
  );
