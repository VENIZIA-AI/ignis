/**
 * Shared by the three wikis (IGNIS, ARDOR, VULCAN): a byte-identical copy in each, kept in step by
 * scripts/wiki-shared in VULCAN. Edit it there, never in a copy.
 *
 * The version folders as build-time data: `import { data } from './changelog-versions.data'`.
 */

import type { TVersionEntry } from './changelog-entries';
import { createVersionsLoader } from './changelog-loader';

declare const data: TVersionEntry[];

export { data };

export default createVersionsLoader();
