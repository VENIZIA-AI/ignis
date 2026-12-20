import 'reflect-metadata';

import { BaseHelper } from '#src/common/base-helper';
import { Logger } from '#src/common/logger';
import { type TBindingKey, type TClass, type TMetadataKey } from '#src/common/types';
import { MetadataKeys } from '../metadata/common/constants.ts';
import {
  type IBindingKeyRecord,
  type IInjectMetadata,
  type IPropertyMetadata,
} from './common/types.ts';

/** Central metadata registry for storing and retrieving decorator metadata. */
export class MetadataRegistry extends BaseHelper {
  constructor() {
    super({ scope: MetadataRegistry.name });
  }

  define<Target extends object = object, Value = unknown>(opts: {
    target: Target;
    key: TMetadataKey;
    value: Value;
  }): void {
    const { target, key, value } = opts;

    Logger.debug(
      '[define] Set metadata | target: %s | key: %s | value: %j',
      target.constructor.name,
      key.toString(),
      value,
    );

    Reflect.defineMetadata(key, value, target);
  }

  get<Target extends object = object, Value = unknown>(opts: {
    target: Target;
    key: TMetadataKey;
  }): Value | undefined {
    const { target, key } = opts;

    return Reflect.getMetadata(key, target);
  }

  has<Target extends object = object>(opts: { target: Target; key: TMetadataKey }): boolean {
    const { target, key } = opts;

    return Reflect.hasMetadata(key, target);
  }

  delete<Target extends object = object>(opts: { target: Target; key: TMetadataKey }): boolean {
    const { target, key } = opts;

    return Reflect.deleteMetadata(key, target);
  }

  getKeys<Target extends object = object>(opts: { target: Target }): TMetadataKey[] {
    const { target } = opts;

    return (
      Reflect.getMetadataKeys(target)?.filter((key) => {
        return typeof key === 'symbol' || typeof key === 'string';
      }) ?? []
    );
  }

  getMethodNames<T = unknown>(opts: { target: TClass<T> }): string[] {
    const { target } = opts;
    const prototype = target.prototype;
    const methods = Object.getOwnPropertyNames(prototype).filter((name) => {
      return name !== 'constructor' && typeof prototype[name] === 'function';
    });

    return methods;
  }

  clearMetadata<T extends object = object>(opts: { target: T }): void {
    const { target } = opts;
    const keys = Reflect.getMetadataKeys(target);

    for (const key of keys) {
      Reflect.deleteMetadata(key, target);
    }
  }

  setPropertyMetadata<T extends object = object>(opts: {
    target: T;
    propertyName: string | symbol;
    metadata: IPropertyMetadata;
  }): void {
    const { target, propertyName, metadata } = opts;

    // Copy-on-write, as for constructor injection: the inherited map belongs to the parent class and
    // every sibling subclass reads it.
    const own: Map<string | symbol, IPropertyMetadata> | undefined = Reflect.getOwnMetadata(
      MetadataKeys.PROPERTIES,
      target.constructor,
    );
    const properties = own ?? new Map(this.getPropertiesMetadata({ target }));

    properties.set(propertyName, metadata);
    Reflect.defineMetadata(MetadataKeys.PROPERTIES, properties, target.constructor);
  }

  getPropertiesMetadata<T extends object = object>(opts: {
    target: T;
  }): Map<string | symbol, IPropertyMetadata> | undefined {
    const { target } = opts;

    return Reflect.getMetadata(MetadataKeys.PROPERTIES, target.constructor);
  }

  getPropertyMetadata<T extends object = object>(opts: {
    target: T;
    propertyName: string | symbol;
  }): IPropertyMetadata | undefined {
    const { target, propertyName } = opts;
    const properties = this.getPropertiesMetadata({ target });

    return properties?.get(propertyName);
  }

  setInjectMetadata<T extends object = object>(opts: {
    target: T;
    index: number;
    metadata: IInjectMetadata;
  }): void {
    const { target, index, metadata } = opts;
    // Copy-on-write: the inherited list belongs to the parent class and every sibling subclass reads it.
    const own: IInjectMetadata[] | undefined = Reflect.getOwnMetadata(MetadataKeys.INJECT, target);
    const injects = own ?? [...(Reflect.getMetadata(MetadataKeys.INJECT, target) ?? [])];
    injects[index] = metadata;
    Reflect.defineMetadata(MetadataKeys.INJECT, injects, target);
  }

  getInjectMetadata<T extends object = object>(opts: { target: T }): IInjectMetadata[] | undefined {
    const { target } = opts;

    return Reflect.getMetadata(MetadataKeys.INJECT, target);
  }

  /** `isProvisional` marks a DERIVED key; a registration replaces it silently, having seen the call-site override. */
  setBindingKey<T extends object = object>(opts: {
    target: T;
    key: TBindingKey;
    isProvisional?: boolean;
  }): void {
    const { target, key, isProvisional = false } = opts;
    const current: IBindingKeyRecord | undefined = Reflect.getOwnMetadata(
      MetadataKeys.BINDING_KEY,
      target,
    );

    // Two apps in one process, one class, two keys: the last registration would decide for both.
    if (current !== undefined && current.key !== key && !current.isProvisional && !isProvisional) {
      Logger.warn(
        '[setBindingKey] Rebound under a different key | target: %s | was: %s | now: %s',
        'name' in target ? target.name : undefined,
        current.key.toString(),
        key.toString(),
      );
    }

    Reflect.defineMetadata(MetadataKeys.BINDING_KEY, { key, isProvisional }, target);
  }

  /** Own metadata only: a subclass is not registered, and the parent key would resolve the wrong binding. */
  getBindingKey<T extends object = object>(opts: { target: T }): TBindingKey | undefined {
    const { target } = opts;
    const record: IBindingKeyRecord | undefined = Reflect.getOwnMetadata(
      MetadataKeys.BINDING_KEY,
      target,
    );

    return record?.key;
  }
}

/** The shared `MetadataRegistry` instance. */
export const metadataRegistry = new MetadataRegistry();
