import { CRUDRoutes } from '#src/controllers/common/index';
import { CRUDControllerFactory } from '#src/controllers/factory/controller';
import {
  controller as controllerDecorator,
  inject,
  repository as repositoryDecorator,
} from '#src/decorators/index';
import { AbstractEntity } from '#src/models/index';
import { BindingNamespaces } from '#src/common/bindings';
import { BindingKey, Container, MetadataRegistry } from '#src/helpers/inversion/index';
import { z } from '@hono/zod-openapi';
import { describe, expect, test } from 'bun:test';
import { untyped } from '../support/untyped.ts';
import { StubRepository } from './stub-repository.ts';

const itemSchema = z.object({ id: z.string(), title: z.string() });

/** One zod object for every schema type, held untyped so the generic abstract signature accepts it without a cast. */
class InjectionProbeItem extends AbstractEntity<typeof itemSchema> {
  constructor() {
    super({ name: InjectionProbeItem.name });
  }

  getSchema<T>(): T {
    return untyped<T>(itemSchema);
  }
}

@repositoryDecorator({ model: InjectionProbeItem, dataSource: 'ProbeDataSource' })
class InjectionProbeItemRepository extends StubRepository {}

const repositoryKey = (opts: { name: string }) => {
  return BindingKey.build<unknown>({ namespace: BindingNamespaces.REPOSITORY, key: opts.name });
};

const buildContainer = () => {
  const container = new Container();
  container
    .bind({ key: repositoryKey({ name: 'InjectionProbeItemRepository' }) })
    .toValue(new InjectionProbeItemRepository('named'));
  container
    .bind({ key: repositoryKey({ name: 'ExplicitProbeRepository' }) })
    .toValue(new InjectionProbeItemRepository('explicit-one'));

  return container;
};

const ItemCRUDController = CRUDControllerFactory.build({
  repository: InjectionProbeItemRepository,
  routes: CRUDRoutes.READ,
});

@controllerDecorator({ path: '/items' })
class ItemController extends ItemCRUDController {}

@controllerDecorator({ path: '/items' })
class ExplicitItemController extends ItemCRUDController {
  constructor(
    @inject({ key: repositoryKey({ name: 'ExplicitProbeRepository' }) })
    repository: ConstructorParameters<typeof ItemCRUDController>[0],
  ) {
    super(repository);
  }
}

/** A second subclass of the same generated base with no constructor: the explicit sibling above must not have rewritten what the base injects. */
@controllerDecorator({ path: '/items' })
class SiblingItemController extends ItemCRUDController {}

const countThrough = async (opts: { controller: ItemController }) => {
  const router = await opts.controller.configure();
  const response = await router.request(`/count?where=${encodeURIComponent('{}')}`);
  const result = await response.json();

  return { status: response.status, body: result };
};

describe('CRUDControllerFactory.build injects the repository class it is given', () => {
  test('a subclass with no constructor resolves its repository and serves GET /count', async () => {
    const container = buildContainer();
    const resolved = container.resolve(ItemController);

    const result = await countThrough({ controller: resolved });
    expect(result).toEqual({
      status: 200,
      body: { count: 'named'.length },
    });
  });

  test('a subclass that declares its own @inject constructor keeps its explicit repository', async () => {
    const container = buildContainer();
    const resolved = container.resolve(ExplicitItemController);

    const result = await countThrough({ controller: resolved });
    expect(result).toEqual({
      status: 200,
      body: { count: 'explicit-one'.length },
    });
  });

  test('an explicit sibling does not change what another subclass of the same base receives', async () => {
    const container = buildContainer();
    const resolved = container.resolve(SiblingItemController);

    const result = await countThrough({ controller: resolved });
    expect(result).toEqual({
      status: 200,
      body: { count: 'named'.length },
    });
  });

  test('a repository class with an empty name is refused when the controller is defined', () => {
    @repositoryDecorator({ model: InjectionProbeItem, dataSource: 'ProbeDataSource' })
    class Anonymous extends StubRepository {}

    Object.defineProperty(Anonymous, 'name', { value: '' });

    expect(() => {
      return CRUDControllerFactory.build({ repository: Anonymous });
    }).toThrow('[CRUDControllerFactory.build] Invalid repository name');
  });
});

describe('CRUDControllerFactory.registerRepositoryInjection - the one injection every generated controller uses', () => {
  test('records repositories.<name> at parameter 0, required', () => {
    class GeneratedProbeController {}

    CRUDControllerFactory.registerRepositoryInjection({
      target: GeneratedProbeController,
      factoryName: 'defineProbeController',
      repositoryName: 'ProbeRepository',
    });

    expect(
      MetadataRegistry.getInstance().getInjectMetadata({ target: GeneratedProbeController }),
    ).toEqual([{ key: repositoryKey({ name: 'ProbeRepository' }), index: 0, isOptional: false }]);
  });

  test('the target is a class - a plain function is a compile error', () => {
    const plainFunction = () => {
      return undefined;
    };

    CRUDControllerFactory.registerRepositoryInjection({
      // @ts-expect-error - a factory registers the injection on the class it generated, never on a plain function
      target: plainFunction,
      factoryName: 'defineProbeController',
      repositoryName: 'ProbeRepository',
    });

    expect(MetadataRegistry.getInstance().getInjectMetadata({ target: plainFunction })).toEqual([
      { key: repositoryKey({ name: 'ProbeRepository' }), index: 0, isOptional: false },
    ]);
  });

  test('an empty name throws before anything is recorded, naming the calling factory', () => {
    class NamelessProbeController {}

    expect(() => {
      return CRUDControllerFactory.registerRepositoryInjection({
        target: NamelessProbeController,
        factoryName: 'defineProbeController',
        repositoryName: '',
      });
    }).toThrow('[defineProbeController] Invalid repository name');
    expect(
      MetadataRegistry.getInstance().getInjectMetadata({ target: NamelessProbeController }),
    ).toBeUndefined();
  });
});
