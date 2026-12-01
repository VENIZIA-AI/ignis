import { ResolverUtility } from '@venizia/ignis-helpers/common';
import { ExecutionFrames, getError } from '@venizia/ignis-helpers/core';
import type { ILogger } from '@venizia/ignis-helpers/core';
import { MetadataRegistry, ScopeWriteGuards } from '@venizia/ignis-kernel';
import type { IModelRegistryEntry } from '@venizia/ignis-kernel';
import { ScopeThroughLink } from '@/relational/core/scope/through';
import { BaseSearchEntity } from '@/search/core/models';
import { getTableColumns, getTableName, is, Table } from 'drizzle-orm';

/** Boot-time checks for models that declare `settings.access` (scope filtering). */
export class ScopeFilterUtility {
  /**
   * Why a `through` chain cannot work, or undefined. Walks from `name` toward the model that holds a resolver: every
   * hop needs a `one` relation with a single-column key, the parent needs an `access`, and the chain is at most
   * `ScopeThroughLink.MAX_DEPTH` hops with no model twice. A key with no index is a warning: it still works, slowly.
   */
  private static throughProblem(opts: {
    name: string;
    models: Map<string, IModelRegistryEntry>;
    logger?: ILogger;
  }): string | undefined {
    const { name, models, logger } = opts;
    let current = models.get(name);
    const visited = new Set([current]);
    let hops = 0;

    while (current?.metadata?.settings?.access?.through) {
      hops += 1;

      if (hops > ScopeThroughLink.MAX_DEPTH) {
        return `through is deeper than ${ScopeThroughLink.MAX_DEPTH} hops`;
      }

      const { schema } = current;

      if (!is(schema, Table)) {
        return 'the model has no table to read a foreign key from';
      }

      let link: ReturnType<typeof ScopeThroughLink.of>;

      try {
        link = ScopeThroughLink.of({
          schema,
          relation: current.metadata.settings.access.through.relation,
          relations: ScopeThroughLink.relationsOf({ entry: current }),
        });
      } catch (error) {
        return error instanceof Error ? error.message : String(error);
      }

      if (hops === 1 && !ScopeThroughLink.isIndexed({ schema, property: link.childProperty })) {
        logger
          ?.for('assertScopeFilterSupported')
          .warn(
            '%s: the foreign key %s has no index, so every scoped read scans the table',
            name,
            link.childProperty,
          );
      }

      const { parentEntry } = link;

      if (!parentEntry?.metadata?.settings?.access) {
        return `the parent ${getTableName(link.parentSchema)} has no access setting`;
      }

      if (visited.has(parentEntry)) {
        return `through goes in a cycle at ${getTableName(link.parentSchema)}`;
      }

      visited.add(parentEntry);
      current = parentEntry;
    }

    return undefined;
  }

  /**
   * Refuses to boot when `settings.access` is declared where it cannot be honoured. Both cases
   * are silent at runtime and fail in OPPOSITE directions: a search-backed model returns more rows,
   * a context-less one returns none: with no execution runner installed there is no request to read.
   */
  static assertScopeFilterSupported(opts: { logger?: ILogger }): void {
    const models = MetadataRegistry.getInstance().getAllModels();

    const sharedTables: string[] = [];
    const unfoundByTable: string[] = [];
    const searchBacked: string[] = [];
    const withoutAmbientContext: string[] = [];
    const invalidWriteGuard: string[] = [];
    const invalidThrough: string[] = [];

    for (const [name, entry] of models) {
      // The registry keeps one model per table, and an `include` or a `through` finds a model by its table: two classes on a
      // table with an `access` among them leave that lookup with the wrong one, or none, and the relation reads every row.
      if (entry.sharesAccess) {
        sharedTables.push(name);
      }

      if (!entry.metadata?.settings?.access) {
        continue;
      }

      const modelClass = ResolverUtility.resolveValue({ value: entry.target });

      if (modelClass === BaseSearchEntity || modelClass.prototype instanceof BaseSearchEntity) {
        searchBacked.push(name);
        continue;
      }

      // The model an `include` or a `through` finds for this model's table must be this model. Two classes on one drizzle table
      // under different registry names leave no mark on the registry, yet the lookup by table name answers the other one.
      const entrySchema = entry.schema;

      if (
        is(entrySchema, Table) &&
        ScopeThroughLink.entryOf({ schema: entrySchema })?.target !== entry.target
      ) {
        unfoundByTable.push(`${name} (table ${getTableName(entrySchema)})`);
      }

      if (!ExecutionFrames.isInstalled()) {
        withoutAmbientContext.push(name);
      }

      const { access } = entry.metadata.settings;

      if (!access.through === !access.resolve) {
        invalidThrough.push(`${name}: declare resolve or through, not both and not neither`);
        continue;
      }

      if (access.through) {
        const problem = ScopeFilterUtility.throughProblem({ name, models, logger: opts.logger });

        if (access.onMissing !== undefined) {
          invalidThrough.push(
            `${name}: onMissing is not available on through, a parent that resolves no scope always denies`,
          );
        }

        if (access.columns || access.write) {
          invalidThrough.push(`${name}: columns and write belong to a resolver, not to through`);
        }

        if (problem) {
          invalidThrough.push(`${name}: ${problem}`);
        }

        continue;
      }

      const { columns, write } = access;
      const writeGuard = write?.mode;

      if (writeGuard !== undefined && !ScopeWriteGuards.isValid(writeGuard)) {
        invalidWriteGuard.push(
          `${name}: write.mode '${String(writeGuard)}' is not reject or assign`,
        );
      }

      if (columns !== undefined) {
        const schema: unknown = 'schema' in modelClass ? modelClass.schema : undefined;
        const known = is(schema, Table) ? Object.keys(getTableColumns(schema)) : undefined;

        if (!Array.isArray(columns) || columns.length === 0) {
          invalidWriteGuard.push(`${name}: columns must be a non-empty list of property names`);
        } else {
          const unknown = columns.filter(
            (column) => known !== undefined && !known.includes(column),
          );

          if (unknown.length > 0) {
            invalidWriteGuard.push(
              `${name}: columns names ${unknown.join(', ')}, which the model does not have`,
            );
          }
        }
      }
    }

    if (unfoundByTable.length > 0) {
      throw getError({
        message: [
          `[assertScopeFilterSupported] a model with settings.access is not the model its table resolves to | models: ${unfoundByTable.join(', ')}`,
          'A relation to the table, and a through, find the model by its table. Another model class is registered for the same table, so the lookup answers that one and the relation reads EVERY row, scoped or not.',
          'Give each table one model class, and decorate that class (pass it as the repository entityClass).',
        ].join(' | '),
      });
    }

    if (sharedTables.length > 0) {
      throw getError({
        message: [
          `[assertScopeFilterSupported] two model classes share a table, and one has settings.access | tables: ${sharedTables.join(', ')}`,
          'A relation to the table, and a through, find the model by its table. With two models there the lookup finds the wrong one or none, and the relation returns EVERY row, scoped or not.',
          'Give each table one model class, and decorate that class (pass it as the repository entityClass).',
        ].join(' | '),
      });
    }

    if (searchBacked.length > 0) {
      throw getError({
        message: [
          `[assertScopeFilterSupported] settings.access on a search-backed model | models: ${searchBacked.join(', ')}`,
          'Search repositories never read this setting, so no row scope is applied.',
          'Unlike the relational path, a missing scope here returns MORE rows rather than none - nothing fails, the result is just wider.',
          'Scope the search query in the application, and remove settings.access from the model.',
        ].join(' | '),
      });
    }

    if (invalidThrough.length > 0) {
      throw getError({
        message: [
          `[assertScopeFilterSupported] invalid settings.access.through | ${invalidThrough.join(' | ')}`,
          'A model declares resolve or through. A through names a one relation whose parent has an access of its own.',
        ].join(' | '),
      });
    }

    if (invalidWriteGuard.length > 0) {
      throw getError({
        message: [
          `[assertScopeFilterSupported] invalid settings.access write guard | ${invalidWriteGuard.join(' | ')}`,
          'write.mode is reject or assign; columns, when declared, names properties of the model.',
        ].join(' | '),
      });
    }

    if (withoutAmbientContext.length > 0) {
      throw getError({
        message: [
          `[assertScopeFilterSupported] settings.access declared while no execution runner is installed | models: ${withoutAmbientContext.join(', ')}`,
          'access.resolve() reads the current execution frame and its request.',
          'With no context store every resolve() returns undefined, onMissing denies by default, and EVERY query on these models matches zero rows - with nothing naming the flag as the cause.',
          'Serve the models from an application of @venizia/ignis, or call ExecutionRunner.install(), or remove settings.access.',
        ].join(' | '),
      });
    }
  }
}
