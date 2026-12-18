import { HTTPWire } from '#src/http/common/wire';
import { describe, expect, test } from 'bun:test';

describe('HTTPWire.toRequestBody', () => {
  test('a body fetch takes is sent as it is; FormData is flagged', () => {
    const form = new FormData();
    const stream = new ReadableStream();

    expect(HTTPWire.toRequestBody({ body: 'text' })).toEqual({
      payload: 'text',
      isJSON: false,
      isFormData: false,
    });
    expect(HTTPWire.toRequestBody({ body: form })).toMatchObject({
      payload: form,
      isFormData: true,
    });
    expect(HTTPWire.toRequestBody({ body: stream }).payload).toBe(stream);
  });

  test('a typed array is copied into a Blob, and any other object is JSON', async () => {
    const typed = HTTPWire.toRequestBody({ body: new Uint8Array([1, 2]) });

    expect(typed.payload).toBeInstanceOf(Blob);
    const response = new Response(typed.payload);
    const result = await response.arrayBuffer();
    expect(result).toEqual(new Uint8Array([1, 2]).buffer);
    expect(HTTPWire.toRequestBody({ body: { a: 1 } })).toEqual({
      payload: '{"a":1}',
      isJSON: true,
      isFormData: false,
    });
  });
});
