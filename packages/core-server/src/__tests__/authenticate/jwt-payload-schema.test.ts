import { JWTTokenPayloadSchema } from '#src/components/auth/authenticate/controllers/factory';
import type { IJWTTokenPayload } from '@venizia/ignis-kernel';
import { describe, expect, test } from 'bun:test';

describe('JWTTokenPayloadSchema, what who-am-i documents', () => {
  test('roles is optional and name is documented, as in IJWTTokenPayload', () => {
    const payload: IJWTTokenPayload = { userId: '1', name: 'Ada' };

    const parsed: object = JWTTokenPayloadSchema.parse(payload);

    expect(parsed).toEqual(payload);
  });
});
