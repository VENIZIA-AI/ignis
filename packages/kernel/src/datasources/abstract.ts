import { MetadataRegistry } from '#src/helpers/inversion/index';
import type { TClass } from '@venizia/ignis-helpers/common';
import { DurationMultipliers } from '@venizia/ignis-helpers/common';
import { getError } from '@venizia/ignis-helpers/core';
import type { IDataSource, TAnyDataSourceSchema, TDataSourceOpenMode } from './common/index.ts';
import { DataSourceOpenDefaults, DataSourceOpenModes } from './common/index.ts';
import { DataSourceRoot } from './root.ts';

/** Engine-neutral datasource root - NO SQL members. Every connector family extends this. */
export abstract class AbstractDataSource<
  Settings extends object = {},
  Schema extends TAnyDataSourceSchema = TAnyDataSourceSchema,
  ConfigurableOptions extends object = {},
> extends DataSourceRoot<Settings, Schema, ConfigurableOptions> {
  /** The `open.on` of `@datasource`, `start` when unset. */
  override getOpenMode(): TDataSourceOpenMode {
    const metadata = MetadataRegistry.getInstance().datasources.metadata({
      target: this.constructor,
    });

    return metadata?.open?.on ?? DataSourceOpenModes.START;
  }

  /** The `open.timeout` of `@datasource` in ms (`0` waits for ever), 60 s when unset. */
  override getOpenTimeoutMs(): number {
    const metadata = MetadataRegistry.getInstance().datasources.metadata({
      target: this.constructor,
    });

    return DurationMultipliers.requireMilliseconds({
      duration: metadata?.open?.timeout ?? DataSourceOpenDefaults.TIMEOUT,
      name: 'open.timeout',
    });
  }

  /** Model classes bound to this datasource via `@repository` metadata - paradigm-free (no schema/relation resolution). */
  protected getBoundModelClasses(): Array<TClass<unknown>> {
    return MetadataRegistry.getInstance().datasources.modelClasses({
      // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- `this.constructor` is typed `Function`; here it is the class of this data source
      dataSource: this.constructor as TClass<IDataSource>,
    });
  }

  /** Walks model classes bound to this datasource, reads a connector-specific artifact via `read`, and returns a name-keyed registry - skips undefined reads, throws on duplicate names, honors `autoDiscovery: false`. */
  protected discoverDefinitions<TDefinition extends { name: string }>(opts: {
    read: (modelClass: TClass<unknown>) => TDefinition | undefined;
    label: string;
  }): Record<string, TDefinition> {
    const { read, label } = opts;
    const logger = this.logger.for(this.discoverDefinitions.name);
    const registry = MetadataRegistry.getInstance();

    const metadata = registry.datasources.metadata({ target: this.constructor });

    if (metadata?.autoDiscovery === false) {
      logger.debug('Auto-discovery disabled for %s', this.name);

      return {};
    }

    const modelClasses = this.getBoundModelClasses();

    const definitions: Record<string, TDefinition> = {};
    const definitionOwners = new Map<string, string>();

    for (const modelClass of modelClasses) {
      const definition = read(modelClass);

      if (!definition) {
        logger.warn(
          'Model has no %s definition | Skipping | Name: %s | Model: %s',
          label,
          this.name,
          modelClass.name,
        );
        continue;
      }

      const existingOwner = definitionOwners.get(definition.name);

      if (existingOwner !== undefined && existingOwner !== modelClass.name) {
        throw getError({
          message: `[${this.constructor.name}][discoverDefinitions] Duplicate ${label} name '${definition.name}' | Name: ${this.name} | Classes: ${existingOwner}, ${modelClass.name}`,
        });
      }

      definitionOwners.set(definition.name, modelClass.name);
      definitions[definition.name] = definition;
    }

    const names = Object.keys(definitions);
    logger.debug(
      'Detected %s(s) | Name: %s | Count: %s | Names: %j',
      label,
      this.name,
      names.length,
      names,
    );

    return definitions;
  }
}
