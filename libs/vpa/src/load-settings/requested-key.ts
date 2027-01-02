import { AsyncLocalStorage } from "node:async_hooks";

import { Option, pipe } from "effect";

/** @hime5 vpa.requested-key.request */
interface Request {
  readonly key: Option.Option<string>;
}

declare global {
  var vpaRequests: AsyncLocalStorage<Request> | undefined;
}

class Requests {
  readonly #running: AsyncLocalStorage<Request>;

  public constructor() {
    globalThis.vpaRequests ??= new AsyncLocalStorage<Request>();
    this.#running = globalThis.vpaRequests;
  }

  public readonly run = <Value>(request: Request, load: () => Value): Value =>
    this.#running.run(request, load);

  public readonly current = (): Option.Option<Request> =>
    Option.fromUndefinedOr(this.#running.getStore());
}

/** @hime5 vpa.requested-key.requests */
const requests = new Requests();

/** @internal */
export const requesting = <Value>(key: Option.Option<string>, load: () => Value): Value =>
  requests.run({ key }, load);

/** @stability experimental */
export const requestedKey = (): Option.Option<string> =>
  pipe(
    requests.current(),
    Option.flatMap(({ key }) => key),
  );
