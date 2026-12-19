import { ArtifactTypes } from '#src/helpers/inversion/common/constants';
import type { TArtifactCondition } from '#src/helpers/inversion/common/types/artifact';
import { MetadataRegistry } from '#src/helpers/inversion/registry';
import { SingletonRealm } from '#src/helpers/singleton-realm';
import type { TClass } from '@venizia/ignis-helpers/common';
import { Resolver } from '@venizia/ignis-inversion';
import { ApplicationError, BaseHelper, getError } from '@venizia/ignis-helpers/core';
import { ArtifactGroup } from './artifact-group.ts';
import type {
  IArtifactGroup,
  IArtifactIndex,
  IConditionalArtifactIndex,
  TArtifactIndexInput,
} from './common/types/artifacts.ts';
import { ArtifactIndexFields, type TArtifactIndexField } from './common/constants.ts';

/** Turns a `configs.artifacts` input into the classes to register: flattens nested indexes, drops the classes whose `when` says no, orders the rest. It never touches the container - `registerArtifacts` does the binding. */
export class ArtifactIndexHelper extends BaseHelper {
  static readonly SINGLETON_REALM_KEY = 'artifact-index-helper';

  private constructor() {
    super({ scope: ArtifactIndexHelper.name });
  }

  static getInstance(): ArtifactIndexHelper {
    return SingletonRealm.resolve({
      key: ArtifactIndexHelper.SINGLETON_REALM_KEY,
      create: () => {
        return new ArtifactIndexHelper();
      },
    });
  }

  /** Maps an artifact type to the index field that carries it. `ArtifactTypes.MODEL` is deliberately absent: a model has a binding namespace but no index field, because its repository registers it. */
  private static readonly INDEX_FIELD_BY_TYPE: Record<string, string> = {
    [ArtifactTypes.CONFIGURATION]: ArtifactIndexFields.CONFIGURATIONS,
    [ArtifactTypes.DATASOURCE]: ArtifactIndexFields.DATA_SOURCES,
    [ArtifactTypes.COMPONENT]: ArtifactIndexFields.COMPONENTS,
    [ArtifactTypes.REPOSITORY]: ArtifactIndexFields.REPOSITORIES,
    [ArtifactTypes.SERVICE]: ArtifactIndexFields.SERVICES,
    [ArtifactTypes.CONTROLLER]: ArtifactIndexFields.CONTROLLERS,
  };

  /** The index a decorator-only application has: every class a stereotype saw at import time, bucketed by its type. `when` and `order` still apply - `resolve` does that, exactly as it does for a declared index. */
  buildDiscoveredIndex(): IArtifactIndex {
    const { artifacts } = MetadataRegistry.getInstance();
    const index: Record<string, TClass<unknown>[]> = {};
    const custom: Record<string, TClass<unknown>[]> = {};

    const targets = artifacts.list();

    for (const target of targets) {
      if (!Resolver.isClass<unknown>(target)) {
        continue;
      }

      const type = artifacts.get({ target })?.type;
      const field = type ? ArtifactIndexHelper.INDEX_FIELD_BY_TYPE[type] : undefined;

      if (type && !field && ArtifactTypes.definitionOf({ type })) {
        custom[type] = [...(custom[type] ?? []), target];
        continue;
      }

      if (field) {
        index[field] = [...(index[field] ?? []), target];
      }
    }

    return Object.keys(custom).length > 0 ? { ...index, custom } : index;
  }

  /** Every kind of the input, each already filtered by `when` and sorted by `order`, keyed the way `IArtifactIndex` is. */
  async resolve(opts: {
    input: TArtifactIndexInput;
    application: unknown;
  }): Promise<Required<IArtifactIndex>> {
    const { input, application } = opts;
    const indexes = await this.flatten({ input, application });

    const rawConfigurations = await this.select({
      indexes,
      field: ArtifactIndexFields.CONFIGURATIONS,
      application,
    });
    const configurations = this.sortConfigurationsTopologically({
      classes: rawConfigurations,
    });

    // Fields are chosen one after another: a `when` that throws stops the boot before a later field's `when` runs, and the error names the first field that failed.
    /* eslint-disable @venizia/prefer-promise-all */
    const dataSources = await this.select({
      indexes,
      field: ArtifactIndexFields.DATA_SOURCES,
      application,
    });
    const components = await this.select({
      indexes,
      field: ArtifactIndexFields.COMPONENTS,
      application,
    });
    const repositories = await this.select({
      indexes,
      field: ArtifactIndexFields.REPOSITORIES,
      application,
    });
    const services = await this.select({
      indexes,
      field: ArtifactIndexFields.SERVICES,
      application,
    });
    const controllers = await this.select({
      indexes,
      field: ArtifactIndexFields.CONTROLLERS,
      application,
    });

    const custom = await this.selectCustom({ indexes, application });
    /* eslint-enable @venizia/prefer-promise-all */

    return { configurations, dataSources, components, repositories, services, controllers, custom };
  }

  /** The classes of each custom type across every index, each type chosen like a built-in field (`when`, `order`, no duplicates). Types come in the order they are first named. */
  private async selectCustom(opts: {
    indexes: IArtifactIndex[];
    application: unknown;
  }): Promise<Record<string, TClass<unknown>[]>> {
    const { indexes, application } = opts;
    const types = [
      ...new Set(
        indexes.flatMap((index) => {
          return Object.keys(index.custom ?? {});
        }),
      ),
    ];
    const custom: Record<string, TClass<unknown>[]> = {};

    for (const type of types) {
      const chosen = await this.choose({
        listed: indexes.flatMap((index) => {
          return [...(index.custom?.[type] ?? [])];
        }),
        label: `custom.${type}`,
        application,
      });
      custom[type] = chosen;
    }

    return custom;
  }

  /**
   * Topologically sort configurations based on `after` dependencies.
   * Siblings with no dependency relation are sorted deterministically by class name.
   * Throws if an unknown `after` dependency is referenced or if a dependency cycle is detected.
   */
  sortConfigurationsTopologically<T>(opts: { classes: ReadonlyArray<TClass<T>> }): TClass<T>[] {
    const { classes } = opts;

    if (classes.length === 0) {
      return [];
    }

    const registry = MetadataRegistry.getInstance();

    // Keyed by the class itself: two configurations may share a name (a minified build renames them),
    // and a name-keyed graph silently drops one of them.
    const inDegree = new Map<TClass<T>, number>();
    const adjacency = new Map<TClass<T>, TClass<T>[]>();

    for (const target of classes) {
      inDegree.set(target, 0);
      adjacency.set(target, []);
    }

    for (const target of classes) {
      const metadata = registry.artifacts.get({ target });
      const afterList = metadata?.after ?? [];

      for (const prereq of afterList) {
        // A string names a class, the only form that can; a class is matched by identity.
        const prereqClass =
          typeof prereq === 'function'
            ? classes.find((candidate) => {
                return candidate === prereq;
              })
            : classes.find((candidate) => {
                return candidate.name === String(prereq);
              });

        if (!prereqClass) {
          const prereqName = typeof prereq === 'function' ? prereq.name : String(prereq);
          throw getError({
            message: `[sortConfigurationsTopologically][${target.name}] Declared 'after' dependency '${prereqName}' is not registered as a configuration`,
          });
        }

        adjacency.get(prereqClass)!.push(target);
        inDegree.set(target, (inDegree.get(target) ?? 0) + 1);
      }
    }

    // Kahn's algorithm. Siblings run in class-name order; a minified build renames classes, so an
    // order that matters belongs in `after`.
    const byName = (a: TClass<T>, b: TClass<T>) => {
      return a.name.localeCompare(b.name);
    };

    const available = classes
      .filter((target) => {
        return inDegree.get(target) === 0;
      })
      .sort(byName);
    const sorted: TClass<T>[] = [];

    while (available.length > 0) {
      const current = available.shift()!;
      sorted.push(current);

      const dependents = adjacency.get(current) ?? [];

      for (const dependent of dependents) {
        const newDeg = inDegree.get(dependent)! - 1;
        inDegree.set(dependent, newDeg);

        if (newDeg === 0) {
          available.push(dependent);
          available.sort(byName);
        }
      }
    }

    if (sorted.length !== classes.length) {
      const unvisited = classes
        .filter((target) => {
          return !sorted.includes(target);
        })
        .map((target) => {
          return target.name;
        });
      throw getError({
        message: `[sortConfigurationsTopologically] Dependency cycle detected in configurations: ${unvisited.join(', ')}`,
      });
    }

    return sorted;
  }

  /** Every entry of a kind must be a class. `undefined` is what an import cycle leaves - the index was read before a class's module finished loading - so it gets a message that names the cause instead of a crash on `.name`. */
  private assertClasses(opts: {
    field: string;
    classes: ReadonlyArray<unknown> | undefined;
  }): void {
    const position = (opts.classes ?? []).findIndex((target) => {
      return typeof target !== 'function';
    });

    if (position >= 0) {
      throw getError({
        message: `[ArtifactIndex] '${opts.field}' lists an entry that is not a class (position ${position}) | Usually an import cycle: the index was read before that class's module finished loading. The module that imports the index (or @venizia/ignis-boot/auto) must not define decorated classes or be imported by them`,
      });
    }
  }

  /** One index, or arrays nested to any depth, as a flat list in input order; a conditional entry contributes its subtree only when its `when` answers true. */
  async flatten(opts: {
    input: TArtifactIndexInput;
    application: unknown;
  }): Promise<IArtifactIndex[]> {
    const { input, application } = opts;

    if (ArtifactGroup.isGroup(input)) {
      const result = await this.contentOf({ group: input });

      return this.flatten({ input: result, application });
    }

    if (Array.isArray(input)) {
      const nested = await Promise.all(
        input.map((entry) => {
          return this.flatten({ input: entry, application });
        }),
      );

      return nested.flat();
    }

    if (this.isConditional(input)) {
      const isSelected = await this.decide({
        when: input.when,
        subject: 'a conditional index entry',
        application,
      });

      if (!isSelected) {
        this.logger.debug('Skipped by condition | conditional index entry');

        return [];
      }

      return this.flatten({ input: input.index, application });
    }

    return [input];
  }

  /** A group's classes: inlined at build time, else the resolver `@venizia/ignis-boot/auto` installs. Never empty - a group that names nothing is a typo or a moved folder. */
  private async contentOf(opts: { group: IArtifactGroup }): Promise<IArtifactIndex> {
    const { group } = opts;
    const content = await ArtifactGroup.resolveContent({ group });

    const { custom = {}, ...lists } = content;

    // One element type for the six categories, so `.map` is callable on every member of the union.
    const listEntries = Object.entries(lists);
    const customEntries = Object.entries(custom);

    for (const [field, classes] of listEntries) {
      this.assertClasses({ field, classes });
    }

    for (const [type, classes] of customEntries) {
      this.assertClasses({ field: `custom.${type}`, classes });
    }

    const categories: Array<ReadonlyArray<TClass<unknown>> | undefined> = [
      ...Object.values(lists),
      ...Object.values(custom),
    ];
    const names = categories.flatMap((classes) => {
      return (classes ?? []).map((target) => {
        return target.name;
      });
    });

    if (names.length === 0 && !group.categories) {
      throw getError({
        message: `[ArtifactGroup] '${group.folder ?? '<application>'}' resolved to no class | Defined in ${group.site ?? 'an unknown module'} - check the folder name and that its classes carry a stereotype decorator`,
      });
    }

    this.logger.info('[ArtifactGroup] %s -> %s', group.folder ?? '<application>', names.join(', '));

    return content;
  }

  /** Positional on purpose: a type predicate narrows its own parameter, and an options object would narrow the wrapper instead of `input`. */
  private isConditional(
    entry: IArtifactIndex | IConditionalArtifactIndex,
  ): entry is IConditionalArtifactIndex {
    return 'when' in entry && 'index' in entry;
  }

  /** The classes of one kind across every index, minus those whose `when` says no, sorted by `order` (stable). The `when` conditions run concurrently: each reads config and environment, never another artifact. */
  async select<Field extends TArtifactIndexField>(opts: {
    indexes: IArtifactIndex[];
    field: Field;
    application: unknown;
  }): Promise<NonNullable<IArtifactIndex[Field]>[number][]> {
    const { indexes, field, application } = opts;

    return this.choose({
      listed: indexes.flatMap((index) => {
        return [...(index[field] ?? [])];
      }),
      label: field,
      application,
    });
  }

  /** The shared half of `select` and `selectCustom`: the listed classes de-duplicated, minus those whose `when` says no, sorted by `order`. */
  private async choose<Listed extends TClass<unknown>>(opts: {
    listed: ReadonlyArray<Listed>;
    label: string;
    application: unknown;
  }): Promise<Listed[]> {
    const { label, application } = opts;
    const registry = MetadataRegistry.getInstance();

    // De-duplicated: discovery and a declared index can name the same class, and registering it
    // twice trips `bootChecks.binding.allowOverride: false`. First mention wins its position.
    const listed = [...new Set(opts.listed)];
    this.assertClasses({ field: label, classes: listed });
    const decisions = await Promise.all(
      listed.map((target) => {
        return this.isSelected({ target, application });
      }),
    );

    const kept = listed.filter((target, position) => {
      if (decisions[position]) {
        return true;
      }

      this.logger.debug('Skipped by condition | field: %s | class: %s', label, target.name);

      return false;
    });

    return kept
      .map((target, position) => {
        return {
          target,
          position,
          order: registry.artifacts.get({ target })?.order ?? 0,
        };
      })
      .sort((a, b) => {
        return a.order - b.order || a.position - b.position;
      })
      .map((entry) => {
        return entry.target;
      });
  }

  private async isSelected(opts: {
    target: TClass<unknown>;
    application: unknown;
  }): Promise<boolean> {
    const { target, application } = opts;
    const when = MetadataRegistry.getInstance().artifacts.get({ target })?.when;

    if (!when) {
      return true;
    }

    return this.decide({ when, subject: `${target.name}`, application });
  }

  /** Runs one `when` and, when it throws or rejects, names who owned it and keeps the original as the cause. Boot-time only. */
  private async decide(opts: {
    when: TArtifactCondition;
    subject: string;
    application: unknown;
  }): Promise<boolean> {
    const { when, subject, application } = opts;

    try {
      const result = await when({ application });

      return result;
    } catch (error) {
      const prefix = `[ArtifactIndexHelper] the \`when\` of ${subject} threw`;

      // A catalogued error keeps its code, args and status, so a caller that matches on them needs no change. The message stays the template: a filled one would print arg values outside the redaction of `args`. `toFilledText()` on the wrapper fills it.
      if (ApplicationError.isApplicationError(error)) {
        throw getError({
          message: {
            text: `${prefix} | ${error.message}`,
            code: error.normalized.code,
            args: error.normalized.args,
          },
          statusCode: error.statusCode,
          cause: error,
        });
      }

      throw getError({
        message: `${prefix} | ${error instanceof Error ? error.message : 'a value that is not an Error was thrown'}`,
        cause: error,
      });
    }
  }
}
