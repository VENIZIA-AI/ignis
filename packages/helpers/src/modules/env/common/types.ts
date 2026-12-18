import type { TNullable } from '#src/common/types/index';

/** Options of `get` that run a `transform` over the raw value; `defaultValue` applies when the value is unset or blank, without calling `transform`, or when `transform` answers null or undefined. */
export interface IApplicationEnvironmentTransformOptions<R> {
  transform: (raw: string | undefined) => R;
  defaultValue?: R;
}

/** A `transform` that may answer null or undefined, with the `defaultValue` that then applies: the read answers `R`. */
export interface IApplicationEnvironmentDefaultedTransformOptions<R> {
  transform: (raw: string | undefined) => TNullable<R>;
  defaultValue: R;
}

/** Read and write contract of the application environment store. Every value is a string: `get` answers the raw string (or `undefined`), the `defaultValue` of a string read, or what a `transform` makes of the raw string. */
export interface IApplicationEnvironment {
  get(key: string): string | undefined;
  get(key: string, opts: { defaultValue: string }): string;
  /** A transform that may answer nothing, with the `defaultValue` that then applies: the `defaultValue` fixes `R`. */
  get<R>(key: string, opts: IApplicationEnvironmentDefaultedTransformOptions<R>): R;
  /** What the transform makes of the raw string: `R` is inferred from the transform. */
  get<R>(key: string, opts: IApplicationEnvironmentTransformOptions<R>): R;
  getRequired(key: string): string;
  getRequired<R>(key: string, opts: { transform: (raw: string) => TNullable<R> }): R;
  set(key: string, value: string | undefined): void;
}
