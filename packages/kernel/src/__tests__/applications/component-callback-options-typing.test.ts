import { BaseComponent } from '#src/components/index';
import type { IComponentMixin } from '#src/mixins/index';
import type { TValueOrPromise } from '@venizia/ignis-helpers/common';
import { describe, expect, test } from 'bun:test';

/**
 * Type cases, checked by `bun check`. ARDOR's `IPCComponent` hit the first one: an options literal
 * that holds a value built elsewhere (a contract from a `const` generic `define`) next to a callback.
 * The generic overload of `component()` used to be tried as well, inferred the options from that very
 * literal and left the callback's parameters implicit `any` (TS7031). The other cases are the shapes
 * the fix must not change.
 */
interface ISchema {
  parse(value: unknown): unknown;
}

interface ICommand {
  readonly command: string;
  readonly request?: { readonly args: ISchema };
  readonly scope?: string;
  readonly response: { readonly schema: ISchema };
}

interface IContract {
  readonly version: string;
  readonly commands: Readonly<Record<string, ICommand>>;
  readonly events: Readonly<Record<string, { readonly schema: ISchema }>>;
}

interface IFailure {
  remote: string;
  error: unknown;
}

interface IContractOptions {
  timeout?: number;
  onError?: (failure: IFailure) => void;
  contract?: IContract;
}

const defineContract = <const C extends IContract>(opts: { contract: C }): C => {
  return opts.contract;
};

const contract = defineContract({
  contract: {
    version: '1',
    commands: {
      PING: {
        command: 'shell.ping',
        response: {
          schema: {
            parse: (value) => {
              return value;
            },
          },
        },
      },
    },
    events: {},
  },
});

class ContractComponent extends BaseComponent<IContractOptions> {
  constructor() {
    super({ scope: ContractComponent.name });
  }

  binding(): TValueOrPromise<void> {}
}

class PlainComponent extends BaseComponent<{ label: string }> {
  constructor() {
    super({ scope: PlainComponent.name });
  }

  binding(): TValueOrPromise<void> {}
}

/** The options type is a class parameter: the options literal decides it, the way a table-typed component does. */
class SchemaComponent<Schema extends object = { a: 1 }> extends BaseComponent<{ schema: Schema }> {
  constructor() {
    super({ scope: SchemaComponent.name });
  }

  binding(): TValueOrPromise<void> {}
}

declare const components: IComponentMixin;

const typeCases = () => {
  components.component(ContractComponent, {
    options: {
      contract,
      onError: ({ remote, error }) => {
        const text: string = remote + String(error);

        return text.length > 0 ? undefined : undefined;
      },
    },
  });

  components.component(ContractComponent, {
    options: {
      contract,
      onError: ({ remote }) => {
        // @ts-expect-error the parameter keeps the class's type: remote is a string
        return remote.nope;
      },
    },
  });

  const typed: { label: string } = { label: 'x' };

  components.component(PlainComponent, { options: typed });
  components.component(PlainComponent);
  components.component<PlainComponent, { label: string }>(PlainComponent, { options: typed });

  components.component(SchemaComponent, { options: { schema: { b: 2 } } });
  components.component<SchemaComponent<{ b: 2 }>, { schema: { b: 2 } }>(SchemaComponent, {
    options: { schema: { b: 2 } },
  });

  // @ts-expect-error a field the options do not have
  components.component(ContractComponent, { options: { contract, nope: 1 } });

  // @ts-expect-error a wrong value
  components.component(ContractComponent, { options: { timeout: 'x' } });
};

describe('callback options typing of component()', () => {
  test('the type cases compile', () => {
    expect(typeof typeCases).toBe('function');
  });
});
