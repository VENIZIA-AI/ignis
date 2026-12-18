import { ArtifactTypes } from '#src/helpers/inversion/index';
import { describe, expect, test } from 'bun:test';

describe('ArtifactTypes', () => {
  test('validates its own vocabulary', () => {
    expect(ArtifactTypes.values()).toHaveLength(7);
    expect(ArtifactTypes.isValid('configuration')).toBe(true);
    expect(ArtifactTypes.isValid('service')).toBe(true);
    expect(ArtifactTypes.isValid('widget')).toBe(false);
  });
});
