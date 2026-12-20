/**
 * Test preload: `bun test --preload @venizia/dev-configs/testing/tmpdir-preload` makes a run keep its
 * temp folders in the repository, like `make test` does. Put it in the `test` script of a package.
 */
import { RepoTmp } from './repo-tmp';

RepoTmp.apply();
