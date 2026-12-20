/**
 * Shared by the three wikis (IGNIS, ARDOR, VULCAN): a byte-identical copy in each, kept in step by
 * scripts/wiki-shared in VULCAN. Edit it there, never in a copy.
 *
 * The changelog entries as build-time data: `import { data } from './changelog.data'`.
 */

import type { TChangelogEntry } from './changelog-entries';
import { createEntriesLoader } from './changelog-loader';

declare const data: TChangelogEntry[];

export { data };

export default createEntriesLoader();
