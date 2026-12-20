import type { IBFFResponseEnvelope } from '#src/envelope/common/index';
import { BFFEnvelope } from '#src/envelope/encode';
import { BaseHelper, RequestIdGenerator } from '@venizia/ignis-helpers/core';
import type { IBFFTransport } from './common/types.ts';

/**
 * No worker, no browser - the seam that makes a BFF testable in-process. It still runs the full
 * envelope round trip, and that is the whole point: a bare pass-through lets a route pass here and
 * hang over a real Worker, because only the envelope applies the synthetic origin, buffers a
 * streaming body, and reduces a thrown error to `{ text, code, args }`. A test is worth what its
 * differences from production are worth.
 *
 * What it deliberately does NOT mirror is the timeout: in-process there is no message that can be
 * lost, so a handler either settles or the caller's own test timeout fires.
 */
export class InProcessBFFTransport extends BaseHelper implements IBFFTransport {
  private readonly handler: (request: Request) => Promise<Response>;
  private readonly requestIdGenerator = new RequestIdGenerator({
    scope: InProcessBFFTransport.name,
  });

  constructor(opts: { handler: (request: Request) => Promise<Response> }) {
    super({ scope: InProcessBFFTransport.name });

    this.handler = opts.handler;
  }

  async fetch(opts: { request: Request }): Promise<Response> {
    const id = this.requestIdGenerator.nextId();

    const requestEnvelope = await BFFEnvelope.encodeRequest({
      request: opts.request,
      id,
      url: BFFEnvelope.toSyntheticURL({ url: opts.request.url }),
    });

    let responseEnvelope: IBFFResponseEnvelope;

    try {
      const response = await this.handler(BFFEnvelope.decodeRequest({ envelope: requestEnvelope }));
      const result = await BFFEnvelope.encodeResponse({ response, id });
      responseEnvelope = result;
    } catch (error) {
      this.logger.for(this.fetch.name).error('Handler failed | id: %s | error: %s', id, error);

      // Encoded and decoded rather than rethrown: what a UI receives over a real Worker is a
      // rebuilt `ApplicationError` carrying only the normalised shape - never the original object,
      // its stack or its `extra`.
      throw BFFEnvelope.decodeError({ envelope: BFFEnvelope.encodeError({ id, error }) });
    }

    return BFFEnvelope.decodeResponse({ envelope: responseEnvelope });
  }
}
