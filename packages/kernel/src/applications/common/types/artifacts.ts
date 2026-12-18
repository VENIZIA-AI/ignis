import type { TArtifactCondition } from '#src/helpers/inversion/common/types/artifact';
import type { TClass } from '@venizia/ignis-helpers/common';
import type { BaseComponent } from '../../../components/base.ts';
import type { BaseConfiguration } from '../../../configurations/base.ts';
import type { IDataSource } from '../../../datasources/index.ts';
import type { IBaseRepository } from '../../../repositories/common/types/base-repository.ts';
import type { IService } from '../../../services/common/types.ts';

/** The shape `@venizia/ignis-boot`'s generator emits and `registerArtifacts()` consumes. Fields are registered in this order. */
export interface IArtifactIndex {
  configurations?: ReadonlyArray<TClass<BaseConfiguration>>;
  dataSources?: ReadonlyArray<TClass<IDataSource>>;
  components?: ReadonlyArray<TClass<BaseComponent>>;
  repositories?: ReadonlyArray<TClass<IBaseRepository>>;
  services?: ReadonlyArray<TClass<IService>>;
  controllers?: ReadonlyArray<TClass<unknown>>;
  /** The classes of the types the application declared with `ArtifactTypes.define`, by type name. Registered after the services and before the controllers; a type with no loaded definition is an error. */
  custom?: Readonly<Record<string, ReadonlyArray<TClass<unknown>>>>;
}

/** An index (or nested indexes) registered only when `when` answers true - the run-mode gate: a worker keeps its controllers out of the container instead of mounting routes no security step guards. Extends the never-typed kind fields so code that destructures kinds from a non-array input still compiles against the union. */
export interface IConditionalArtifactIndex extends Partial<Record<keyof IArtifactIndex, never>> {
  when: TArtifactCondition;
  index: TArtifactIndexInput;
}

/** A slice of artifacts whose classes are known only when they are registered: a shared package's `ArtifactGroup`, or `@venizia/ignis-boot/auto`. `content` is inlined by a build; otherwise `resolve` (or the resolver `@venizia/ignis-boot` installs) supplies it. The kind fields are typed never so a walker that destructures kinds still compiles - reading one throws. */
export interface IArtifactGroup extends Partial<Record<keyof IArtifactIndex, never>> {
  readonly isArtifactGroup: true;
  /** The directory name the group covers; undefined for the application's own root. */
  readonly folder: string | undefined;
  /** The module that defined the group, for the resolver and the error messages. */
  readonly site: string | undefined;
  readonly content: IArtifactIndex | undefined;
  /** Globs relative to the package `src` whose classes the group leaves out (`ArtifactGroup.application`). */
  readonly ignore?: ReadonlyArray<string>;
  resolve?(): Promise<IArtifactIndex>;
  /** Set on a slice (`ArtifactGroup.pick`): only these categories are registered, and an empty slice is not an error. */
  readonly categories?: ReadonlyArray<keyof IArtifactIndex>;
}

/** One index, a conditional entry, a group, or any nesting of arrays of them - a library exports one, an application composes several. */
export type TArtifactIndexInput =
  | IArtifactIndex
  | IConditionalArtifactIndex
  | IArtifactGroup
  | TArtifactIndexInput[];
