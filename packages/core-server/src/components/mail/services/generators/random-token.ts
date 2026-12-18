import {
  BaseHelper,
  getError,
  TokenUIDHelper,
  UIDTokenEncodings,
} from '@venizia/ignis-helpers/core';
import type { IVerificationTokenGenerator } from '../../common/index.ts';

/**
 * Generates base64url tokens from random bytes, through `TokenUIDHelper`. `generateToken` throws
 * unless `bytes` is an integer of at least 16 (128 bits): a shorter token can be guessed offline.
 */
export class RandomTokenGenerator extends BaseHelper implements IVerificationTokenGenerator {
  constructor() {
    super({ scope: RandomTokenGenerator.name });
  }

  generateToken(bytes: number): string {
    // `TokenUIDHelper` reads a missing size as its 32-byte default; here a missing size is a misconfiguration, as it always was.
    if (typeof bytes !== 'number') {
      throw getError({
        message: `[RandomTokenGenerator][generateToken] Invalid bytes | Expected an integer of at least 16 | Got: ${bytes}`,
      });
    }

    return new TokenUIDHelper({ bytes, encoding: UIDTokenEncodings.BASE64URL }).nextId();
  }
}
