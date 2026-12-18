import { GRPC, HTTP } from '@venizia/ignis-helpers/common';
import { Parser } from '@venizia/ignis-helpers/core';
import type { Http2ServerResponse } from 'node:http2';
import type { IGRPCNativeAnswer } from './common/types.ts';
import { GRPCHeader } from './header.ts';
import { GRPCStatus } from './status.ts';

/** The longest `grpc-message` of a refusal, in characters: a larger header loses the whole answer. */
const MAX_MESSAGE_CHARACTERS = 1_024;

/** Writes the answer of a native gRPC call on its node stream. */
export class GRPCNativeWriter {
  /** Hands the call to ConnectRPC's handler, which reads the node request and writes the answer and its trailers. */
  static async answer(opts: IGRPCNativeAnswer) {
    const { call, handler, contextValues, headers, node } = opts;
    const universalRequest = node.universalRequestFromNodeRequest(
      call.request,
      call.response,
      undefined,
      contextValues,
    );
    const universalResponse = await handler(universalRequest);
    const header = universalResponse.header ?? new Headers();
    GRPCHeader.merge({ from: headers, into: header });

    await node.universalResponseToNodeResponse({ ...universalResponse, header }, call.response);
  }

  /**
   * Refuses a call before ConnectRPC saw it: one HEADERS frame that also ends the stream ("trailers-only"). A gRPC
   * error travels on HTTP 200. `headers` are the ones a middleware set on its answer.
   */
  static refuse(opts: {
    response: Http2ServerResponse;
    status: number;
    message: string;
    headers?: Headers;
  }) {
    const { response, status, message, headers = new Headers() } = opts;

    if (response.headersSent || response.stream.closed || response.stream.destroyed) {
      return;
    }

    const { stream } = response;

    stream.respond(
      {
        ...GRPCHeader.toRefusal({ headers }),
        ':status': HTTP.ResultCodes.RS_2.Ok,
        [HTTP.Headers.CONTENT_TYPE]: 'application/grpc',
        [GRPC.Headers.GRPC_STATUS]: String(GRPCStatus.fromHTTP({ status })),
        [GRPC.Headers.GRPC_MESSAGE]: GRPCNativeWriter.encodeMessage({ message }),
      },
      { endStream: true },
    );

    // A client still sending its request is told to stop, once the answer is out.
    setImmediate(() => {
      if (!stream.closed && stream.state.remoteClose === 0) {
        stream.close();
      }
    });
  }

  /**
   * The percent-encoded `grpc-message`, as many whole characters as fit: a cut inside an escape or a surrogate pair
   * leaves a value no client can decode. Half a surrogate pair reads as the replacement character.
   */
  private static encodeMessage(opts: { message: string }) {
    let encoded = '';

    for (const character of opts.message) {
      const point = character.codePointAt(0) ?? 0;
      const isHalf = point >= 0xd800 && point <= 0xdfff;
      const next = encodeURIComponent(isHalf ? String.fromCharCode(0xfffd) : character);

      if (encoded.length + next.length > MAX_MESSAGE_CHARACTERS) {
        break;
      }

      encoded += next;
    }

    return encoded;
  }

  /** Refuses with the answer a middleware gave: its status, and the `message` the error handler wrote. */
  static async refuseFrom(opts: { response: Http2ServerResponse; answer: Response }) {
    const { response, answer } = opts;
    const text = await answer.text();

    GRPCNativeWriter.refuse({
      response,
      status: answer.status,
      message: GRPCNativeWriter.readMessage({ text }) ?? answer.statusText,
      headers: answer.headers,
    });
  }

  /** The `message` of a JSON error body, under the error root key too. */
  private static readMessage(opts: { text: string }): string | undefined {
    let body: unknown;

    try {
      body = JSON.parse(opts.text);
    } catch {
      return opts.text || undefined;
    }

    if (!Parser.isRecord(body)) {
      return undefined;
    }

    const holder = [body, ...Object.values(body)].find((entry) => {
      return Parser.isRecord(entry) && typeof entry.message === 'string';
    });

    return Parser.isRecord(holder) ? String(holder.message) : undefined;
  }
}
