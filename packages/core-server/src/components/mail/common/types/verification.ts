import type { IDuration } from '@venizia/ignis-helpers/common';

/** Sizes and lifetimes for generated verification data: code digits, token length, code lifetime, token lifetime. */
export interface IVerificationGenerationOptions {
  codeLength: number;
  /** Length of the verification token in bytes of randomness; an integer of at least 16 (128 bits), or generation throws. */
  tokenLength: number;
  /** Renamed `tokenLength`: the old key is refused at compile time only. */
  tokenBytes?: never;
  codeExpiry: IDuration;
  /** Renamed `codeExpiry`: the old key is refused at compile time only. */
  codeExpiryMinutes?: never;
  tokenExpiry: IDuration;
  /** Renamed `tokenExpiry`: the old key is refused at compile time only. */
  tokenExpiryHours?: never;
}

/** A verification code and token with their generation and expiry times (ISO 8601 strings) and the failed-attempt count. */
export interface IVerificationData {
  verificationCode: string;
  codeGeneratedAt: string;
  codeExpiresAt: string;
  codeAttempts: number;

  verificationToken: string;
  tokenGeneratedAt: string;
  tokenExpiresAt: string;

  lastCodeSentAt: string;
}

/** Generates a numeric verification code. */
export interface IVerificationCodeGenerator {
  generateCode(length: number): string;
}

/** Generates a random verification token. */
export interface IVerificationTokenGenerator {
  generateToken(bytes: number): string;
}

/** Generates a full `IVerificationData` (code, token, timestamps) from the given sizes and lifetimes. */
export interface IVerificationDataGenerator {
  generateVerificationData(options: IVerificationGenerationOptions): IVerificationData;
}
