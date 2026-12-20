// Deliberately no `import 'reflect-metadata'`, and nothing from the package entry: a split chunk
// can evaluate these modules before the entry does.

import { BindingKey } from '#src/modules/binding/common/constants';
import { inject } from '../../modules/metadata/injectors';
import { metadataRegistry } from '../../modules/registry';

class Consumer {
  constructor(
    @inject({ key: BindingKey.build<unknown>({ key: 'values.dependency' }) })
    readonly dependency: string,
  ) {}
}

const injects = metadataRegistry.getInjectMetadata({ target: Consumer });

process.stdout.write(`${String(injects?.[0]?.key)}`);
