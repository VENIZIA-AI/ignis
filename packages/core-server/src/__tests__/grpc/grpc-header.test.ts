import { describe, expect, test } from 'bun:test';
import { GRPCHeader } from '#src/controllers/grpc/native/header';

describe('GRPCHeader.merge', () => {
  test('carries over a header the answer does not set, and never a connection header', () => {
    const into = new Headers({ 'x-own': 'a' });
    const from = new Headers({
      'x-own': 'b',
      'x-request-id': 'r1',
      'content-type': 'text/plain',
      'content-length': '12',
      'content-encoding': 'gzip',
      'http2-settings': 'AAMAAABk',
      connection: 'keep-alive',
      'keep-alive': 'timeout=5',
      'transfer-encoding': 'chunked',
      upgrade: 'h2c',
      te: 'trailers',
      'proxy-connection': 'close',
    });

    GRPCHeader.merge({ from, into });

    expect([...into.keys()].sort()).toEqual(['x-own', 'x-request-id']);
    expect(into.get('x-own')).toBe('a');
  });
});
