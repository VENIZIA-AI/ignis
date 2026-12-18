import { afterEach, describe, expect, test } from 'bun:test';
import { getError } from '@venizia/ignis-helpers/core';
import { model } from '#src/decorators/index';
import { AbstractEntity } from '#src/models/index';
import { MetadataRegistry } from '#src/helpers/inversion/index';

const registry = MetadataRegistry.getInstance();

const KEYS = ['SplitName', 'PlainNamed', 'a_given_name', 'TwinName', 'WithTable', 'Dup', 'Blank'];

class Entity extends AbstractEntity {
  getSchema<T>(): T {
    throw getError({ message: 'no schema is read here' });
  }
}

describe('@model - the name', () => {
  afterEach(() => {
    for (const key of KEYS) {
      registry.models.remove({ name: key });
    }
  });

  test('is the class name by default', () => {
    @model()
    class PlainNamed extends Entity {}

    expect(registry.models.get({ name: 'PlainNamed' })?.target).toBe(PlainNamed);
    expect(registry.models.keyOf({ modelClass: PlainNamed })).toBe('PlainNamed');
  });

  test('is the name the decorator was given', () => {
    @model({ name: 'a_given_name' })
    class NamedByDecorator extends Entity {}

    expect(registry.models.get({ name: 'a_given_name' })?.target).toBe(NamedByDecorator);
    expect(registry.models.list().has('NamedByDecorator')).toBe(false);
    expect(registry.models.keyOf({ modelClass: NamedByDecorator })).toBe('a_given_name');
  });

  test('refuses a second class with the same name, naming the key and both classes', () => {
    @model({ name: 'TwinName' })
    class First extends Entity {}

    const declare = () => {
      @model({ name: 'TwinName' })
      class Second extends Entity {}

      return Second;
    };

    expect(declare).toThrow(
      "The name 'TwinName' is held by First and cannot also be given to Second",
    );
    expect(registry.models.get({ name: 'TwinName' })?.target).toBe(First);
  });

  test('refuses two classes with the same class name', () => {
    const make = () => {
      @model()
      class Dup extends Entity {}

      return Dup;
    };

    const first = make();

    expect(make).toThrow("The name 'Dup' is held by Dup");
    expect(registry.models.get({ name: 'Dup' })?.target).toBe(first);
  });

  test('a class that extends the holder takes the name over (the override pattern)', () => {
    @model({ name: 'TwinName' })
    class Parent extends Entity {}

    @model({ name: 'TwinName' })
    class Child extends Parent {}

    expect(registry.models.get({ name: 'TwinName' })?.target).toBe(Child);
  });

  test('a class that extends the holder but has another schema is refused', () => {
    const left = { marker: 'left' };
    const right = { marker: 'right' };

    @model({ name: 'SplitName' })
    class Whole extends Entity {
      static schema = left;
    }

    const take = () => {
      @model({ name: 'SplitName' })
      class Other extends Whole {
        static override schema = right;
      }

      return Other;
    };

    expect(take).toThrow("The name 'SplitName' is held by Whole");
    expect(registry.models.get({ name: 'SplitName' })?.target).toBe(Whole);
  });

  test('the same class registered again keeps working', () => {
    @model({ name: 'TwinName' })
    class Again extends Entity {}

    model({ name: 'TwinName' })(Again);

    expect(registry.models.get({ name: 'TwinName' })?.target).toBe(Again);
  });

  test('refuses an empty name', () => {
    const declare = () => {
      @model({ name: '' })
      class Blank extends Entity {}

      return Blank;
    };

    expect(declare).toThrow('not a non-empty string');
  });

  test('refuses the old tableName with the new way in the message', () => {
    const declare = () => {
      // @ts-expect-error: `tableName` is removed from the metadata; an untyped app can still give it
      @model({ tableName: 'old' })
      class OldKey extends Entity {}

      return OldKey;
    };

    expect(declare).toThrow('@model({ tableName })');
    expect(declare).toThrow("@model({ name: '...' })");
  });

  test('answers a removed key with a 500, as the other refusals at boot do', () => {
    const declare = () => {
      // @ts-expect-error: `tableName` is removed from the metadata; an untyped app can still give it
      @model({ tableName: 'old' })
      class OldKeyStatus extends Entity {}

      return OldKeyStatus;
    };

    const declareStatic = () => {
      @model()
      class OldStaticStatus extends Entity {
        static readonly TABLE_NAME = 'old';
      }

      return OldStaticStatus;
    };

    expect(declare).toThrow(expect.objectContaining({ statusCode: 500 }));

    expect(declareStatic).toThrow(expect.objectContaining({ statusCode: 500 }));
  });

  test('refuses a static TABLE_NAME with the new way in the message', () => {
    const declare = () => {
      @model()
      class OldStatic extends Entity {
        static readonly TABLE_NAME = 'old';
      }

      return OldStatic;
    };

    expect(declare).toThrow('a static TABLE_NAME');
    expect(declare).toThrow('Drizzle table');
  });

  test('holds the table the entity states, and none when it states none', () => {
    @model()
    class WithTable extends Entity {
      static readonly table = { name: 'with_table', schema: 'app' };
    }

    @model({ name: 'a_given_name' })
    class WithoutTable extends Entity {}

    expect(registry.models.get({ name: 'WithTable' })?.target).toBe(WithTable);
    expect(registry.models.get({ name: 'WithTable' })?.table).toEqual({
      name: 'with_table',
      schema: 'app',
    });
    expect(registry.models.get({ name: 'a_given_name' })?.target).toBe(WithoutTable);
    expect(registry.models.get({ name: 'a_given_name' })?.table).toBeUndefined();
  });
});
