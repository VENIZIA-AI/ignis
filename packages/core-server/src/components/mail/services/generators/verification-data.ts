import { inject } from '#src/metadata/index';
import { DurationMultipliers } from '@venizia/ignis-helpers/common';
import { BaseHelper } from '@venizia/ignis-helpers/core';
// Interfaces are `import type`: with emitDecoratorMetadata on, a value import of a type-only name survives transpilation and the ESM named-import check fails at load.
import type {
  IVerificationCodeGenerator,
  IVerificationData,
  IVerificationDataGenerator,
  IVerificationGenerationOptions,
  IVerificationTokenGenerator,
} from '../../common/index.ts';
import { MailKeys } from '../../common/index.ts';

/** Builds `IVerificationData` from the bound code and token generators, with every timestamp taken at call time. */
export class DefaultVerificationDataGenerator
  extends BaseHelper
  implements IVerificationDataGenerator
{
  constructor(
    @inject({ key: MailKeys.MAIL_VERIFICATION_CODE_GENERATOR })
    private codeGenerator: IVerificationCodeGenerator,

    @inject({ key: MailKeys.MAIL_VERIFICATION_TOKEN_GENERATOR })
    private tokenGenerator: IVerificationTokenGenerator,
  ) {
    super({ scope: DefaultVerificationDataGenerator.name });
  }

  generateVerificationData(options: IVerificationGenerationOptions): IVerificationData {
    const code = this.codeGenerator.generateCode(options.codeLength);
    const token = this.tokenGenerator.generateToken(options.tokenLength);
    const codeExpiryMs = DurationMultipliers.requireMilliseconds({
      duration: options.codeExpiry,
      name: 'codeExpiry',
    });
    const tokenExpiryMs = DurationMultipliers.requireMilliseconds({
      duration: options.tokenExpiry,
      name: 'tokenExpiry',
    });
    const now = new Date().toISOString();

    return {
      verificationCode: code,
      codeGeneratedAt: now,
      codeExpiresAt: new Date(Date.now() + codeExpiryMs).toISOString(),
      codeAttempts: 0,

      verificationToken: token,
      tokenGeneratedAt: now,
      tokenExpiresAt: new Date(Date.now() + tokenExpiryMs).toISOString(),

      lastCodeSentAt: now,
    };
  }
}
