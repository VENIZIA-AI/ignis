import { InventoryArtifacts } from '@fixture/core';
import AutoArtifacts from '@venizia/ignis-boot/auto';

const names = (
  index: Record<string, ReadonlyArray<{ name: string }> | undefined> | undefined,
): string => {
  return Object.values(index ?? {})
    .flatMap((classes) => {
      return (classes ?? []).map((target) => {
        return target.name;
      });
    })
    .sort()
    .join(',');
};

const own = await AutoArtifacts.resolve();

console.log(`own=${names(own)} inventory=${names(InventoryArtifacts.content)}`);
