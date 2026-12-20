import { BindingNamespaces } from '#src/common/bindings';
import { AbstractDataSource } from '#src/datasources/index';
import { repository } from '#src/decorators/index';
import {
  ArtifactTypes,
  BindingKey,
  Container,
  MetadataKeys,
  MetadataRegistry,
} from '#src/helpers/inversion/index';
import { AbstractEntity } from '#src/models/index';
import { RepositoryTypes } from '#src/repositories/index';
import type { IInjectMetadata } from '@venizia/ignis-inversion';
import { describe, expect, test } from 'bun:test';

/** The schema is irrelevant here; `JSON.parse` returns the untyped shape the abstract signature asks for without a cast. */
class TypesProbeModel extends AbstractEntity {
  getSchema<T>(): T {
    return JSON.parse('{}');
  }
}

/** A branded datasource, so the constructor-parameter check accepts it; never configured. */
class TypesProbeDataSource extends AbstractDataSource {
  constructor() {
    super({ scope: TypesProbeDataSource.name });
  }

  async configure(): Promise<void> {}
}

const registry = MetadataRegistry.getInstance();

const dataSourceKey = BindingKey.build<unknown>({
  namespace: BindingNamespaces.DATASOURCE,
  key: TypesProbeDataSource.name,
});

const ownInjectAt = (opts: { target: Function; index: number }): IInjectMetadata | undefined => {
  const injects: IInjectMetadata[] | undefined = Reflect.getOwnMetadata(
    MetadataKeys.INJECT,
    opts.target,
  );

  return injects?.[opts.index];
};

@repository({ type: RepositoryTypes.REMOTE, dataSource: TypesProbeDataSource })
class RemoteProbeRepository {
  readonly dataSource: TypesProbeDataSource;

  constructor(dataSource: TypesProbeDataSource) {
    this.dataSource = dataSource;
  }
}

@repository()
class RemoteProbeChildRepository extends RemoteProbeRepository {}

@repository({ type: RepositoryTypes.RAW, dataSource: TypesProbeDataSource })
class RawProbeRepository {
  constructor(readonly dataSource: TypesProbeDataSource) {}
}

@repository()
class RawProbeChildRepository extends RawProbeRepository {}

@repository({ model: TypesProbeModel, dataSource: TypesProbeDataSource })
class DefaultTypeProbeRepository {
  constructor(readonly dataSource: TypesProbeDataSource) {}
}

@repository({
  type: RepositoryTypes.MODEL,
  model: TypesProbeModel,
  dataSource: TypesProbeDataSource,
})
class ExplicitDefaultProbeRepository {
  constructor(readonly dataSource: TypesProbeDataSource) {}
}

describe('RepositoryTypes', () => {
  test('holds exactly the three repository types and validates against them', () => {
    expect(RepositoryTypes.values()).toEqual([
      RepositoryTypes.MODEL,
      RepositoryTypes.REMOTE,
      RepositoryTypes.RAW,
    ]);
    expect(RepositoryTypes.isValid(RepositoryTypes.MODEL)).toBe(true);
    expect(RepositoryTypes.isValid(RepositoryTypes.REMOTE)).toBe(true);
    expect(RepositoryTypes.isValid(RepositoryTypes.RAW)).toBe(true);
    expect(RepositoryTypes.isValid('relational')).toBe(false);
  });
});

describe(`@repository({ type: ${RepositoryTypes.REMOTE} }) - no model`, () => {
  test('decorates, registers no model binding, and records the type', () => {
    expect(registry.repositories.binding({ name: RemoteProbeRepository.name })).toBeUndefined();
    expect(registry.repositories.metadata({ target: RemoteProbeRepository })?.type).toBe(
      RepositoryTypes.REMOTE,
    );
    expect(registry.artifacts.get({ target: RemoteProbeRepository })?.type).toBe(
      ArtifactTypes.REPOSITORY,
    );
  });

  test('injects the datasource into constructor parameter 0', () => {
    expect(ownInjectAt({ target: RemoteProbeRepository, index: 0 })?.key).toBe(dataSourceKey);

    const container = new Container();
    const dataSource = new TypesProbeDataSource();
    container.bind({ key: dataSourceKey }).toValue(dataSource);

    expect(container.resolve(RemoteProbeRepository).dataSource).toBe(dataSource);
  });

  test('a bare @repository() on a subclass inherits the model-less type and still gets no model binding', () => {
    expect(registry.repositories.metadata({ target: RemoteProbeChildRepository })?.type).toBe(
      RepositoryTypes.REMOTE,
    );
    expect(
      registry.repositories.binding({ name: RemoteProbeChildRepository.name }),
    ).toBeUndefined();
    expect(ownInjectAt({ target: RemoteProbeChildRepository, index: 0 })?.key).toBe(dataSourceKey);
  });

  test('a model passed from JavaScript is refused at decoration', () => {
    expect(() => {
      @repository({
        type: RepositoryTypes.REMOTE,
        // @ts-expect-error - a RepositoryTypes.REMOTE repository has no model
        model: TypesProbeModel,
        dataSource: TypesProbeDataSource,
      })
      class RemoteWithModel {}

      return RemoteWithModel;
    }).toThrow(
      `[validateRepositoryMetadata][@repository][RemoteWithModel] Invalid metadata | A '${RepositoryTypes.REMOTE}' repository takes no 'model'`,
    );
  });
});

describe(`@repository({ type: ${RepositoryTypes.RAW} }) - no model, the datasource's own queries`, () => {
  test('decorates, registers no model binding, records the type and injects the datasource', () => {
    expect(registry.repositories.binding({ name: RawProbeRepository.name })).toBeUndefined();
    expect(registry.repositories.metadata({ target: RawProbeRepository })?.type).toBe(
      RepositoryTypes.RAW,
    );
    expect(registry.artifacts.get({ target: RawProbeRepository })?.type).toBe(
      ArtifactTypes.REPOSITORY,
    );
    expect(ownInjectAt({ target: RawProbeRepository, index: 0 })?.key).toBe(dataSourceKey);
  });

  test('a bare @repository() on a subclass inherits the type and gets no model binding', () => {
    expect(registry.repositories.metadata({ target: RawProbeChildRepository })?.type).toBe(
      RepositoryTypes.RAW,
    );
    expect(registry.repositories.binding({ name: RawProbeChildRepository.name })).toBeUndefined();
    expect(ownInjectAt({ target: RawProbeChildRepository, index: 0 })?.key).toBe(dataSourceKey);
  });

  test('a model passed from JavaScript is refused at decoration', () => {
    expect(() => {
      @repository({
        type: RepositoryTypes.RAW,
        // @ts-expect-error - a RepositoryTypes.RAW repository has no model
        model: TypesProbeModel,
        dataSource: TypesProbeDataSource,
      })
      class RawWithModel {}

      return RawWithModel;
    }).toThrow(
      `[validateRepositoryMetadata][@repository][RawWithModel] Invalid metadata | A '${RepositoryTypes.RAW}' repository takes no 'model'`,
    );
  });
});

describe(`@repository({ type: ${RepositoryTypes.MODEL} }) - the default`, () => {
  test('omitting type selects RepositoryTypes.MODEL: model binding and datasource injection as before', () => {
    expect(registry.repositories.binding({ name: DefaultTypeProbeRepository.name })?.model).toBe(
      TypesProbeModel,
    );
    expect(ownInjectAt({ target: DefaultTypeProbeRepository, index: 0 })?.key).toBe(dataSourceKey);
  });

  test('an explicit RepositoryTypes.MODEL behaves the same', () => {
    expect(
      registry.repositories.binding({ name: ExplicitDefaultProbeRepository.name })?.model,
    ).toBe(TypesProbeModel);
    expect(ownInjectAt({ target: ExplicitDefaultProbeRepository, index: 0 })?.key).toBe(
      dataSourceKey,
    );
  });

  test('RepositoryTypes.MODEL without a model fails at decoration', () => {
    expect(() => {
      // @ts-expect-error - a RepositoryTypes.MODEL repository requires a model
      @repository({ type: RepositoryTypes.MODEL, dataSource: TypesProbeDataSource })
      class ExplicitDefaultWithoutModel {}

      return ExplicitDefaultWithoutModel;
    }).toThrow(
      "[validateRepositoryMetadata][@repository][ExplicitDefaultWithoutModel] Invalid metadata | Missing 'model'",
    );
  });

  test('omitting both type and model fails the same way', () => {
    expect(() => {
      // @ts-expect-error - no type means RepositoryTypes.MODEL, which requires a model
      @repository({ dataSource: TypesProbeDataSource })
      class DefaultWithoutModel {}

      return DefaultWithoutModel;
    }).toThrow(
      "[validateRepositoryMetadata][@repository][DefaultWithoutModel] Invalid metadata | Missing 'model'",
    );
  });
});

describe('@repository with an unknown type', () => {
  test('is refused at decoration and names the valid types', () => {
    expect(() => {
      // @ts-expect-error - 'relational' is not a repository type
      @repository({ type: 'relational', model: TypesProbeModel, dataSource: TypesProbeDataSource })
      class UnknownType {}

      return UnknownType;
    }).toThrow(
      `[validateRepositoryMetadata][@repository][UnknownType] Invalid metadata | Unknown 'type': relational | Expected one of: ${RepositoryTypes.MODEL}, ${RepositoryTypes.REMOTE}, ${RepositoryTypes.RAW}`,
    );
  });
});
