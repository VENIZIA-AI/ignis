import { BaseHelper } from '@venizia/ignis-helpers/core';
import { type FilteredAdapter, type Model } from 'casbin';
import type { SQL } from 'drizzle-orm';
import { CasbinModule } from '../enforcers/casbin-module.ts';
import type {
  ICasbinPolicyFilter,
  ICasbinPolicySource,
  TCasbinPolicyConnector,
} from './common/index.ts';
import { PolicyConnectorResolver } from './connector.ts';
import { DrizzleResult } from './drizzle-result.ts';

/** Read-only base for casbin FilteredAdapters backed by a datasource - owns connector plumbing and no-op write methods; subclasses implement {@link loadFilteredPolicy} per principal. */
export abstract class BaseFilteredAdapter<TFilter = ICasbinPolicyFilter>
  extends BaseHelper
  implements FilteredAdapter
{
  protected readonly dataSource: ICasbinPolicySource;

  constructor(opts: { scope: string; dataSource: ICasbinPolicySource }) {
    super({ scope: opts.scope });
    this.dataSource = opts.dataSource;
  }

  protected resolveConnector(): Promise<TCasbinPolicyConnector> {
    return PolicyConnectorResolver.resolve({
      source: this.dataSource,
      caller: 'BaseFilteredAdapter',
    });
  }

  /** Runs a raw statement and returns its rows. Drizzle's `execute()` shape differs per driver (node-postgres `{ rows }`, postgres-js the row list itself) - never read `.rows` directly. */
  protected async query<TRow>(opts: { statement: SQL }): Promise<TRow[]> {
    const connector = await this.resolveConnector();
    const result = await connector.execute(opts.statement);

    return DrizzleResult.rows<TRow>({ result });
  }

  /** Load ONLY the policies matching `filter` into `model` (the store is read for one principal). */
  abstract loadFilteredPolicy(model: Model, filter: TFilter): Promise<void>;

  isFiltered(): boolean {
    return true;
  }

  // Read-only adapter - write methods are intentional no-ops.
  async loadPolicy(): Promise<void> {}
  async savePolicy(): Promise<boolean> {
    return true;
  }

  async addPolicy(): Promise<void> {}
  async removePolicy(): Promise<void> {}
  async removeFilteredPolicy(): Promise<void> {}

  /** Parse + load casbin policy lines into a model. Shared by subclasses' loadFilteredPolicy. */
  protected async loadLines(opts: { model: Model; lines: string[] }): Promise<void> {
    const { Helper } = await CasbinModule.load();

    for (const line of opts.lines) {
      Helper.loadPolicyLine(line, opts.model);
    }
  }
}
