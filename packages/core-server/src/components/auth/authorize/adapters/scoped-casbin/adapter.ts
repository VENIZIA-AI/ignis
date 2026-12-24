import type { IdType } from '@venizia/ignis-kernel';
import {
  AuthorizationActions,
  AuthorizationDecisions,
  AuthorizationDomainScopes,
  AuthorizationPolicyVariants,
  GrantBuilder,
} from '@venizia/ignis-kernel';
import { type Model } from 'casbin';
import { type SQL, sql } from 'drizzle-orm';
import { BaseFilteredAdapter } from '../base-filtered.ts';
import type {
  ICasbinPolicyFilter,
  ICasbinPolicySource,
  IScopedCasbinEntities,
} from '../common/index.ts';
import { CustomGrantExpander, type TCustomGrantRow } from '../custom-grant-expander.ts';
import { GrantEffect } from '../grant-effect.ts';
import { ScopedCasbinSoftDelete } from '../scoped-casbin-soft-delete.ts';
import { DEFAULT_SCHEMA, type TGrantRow, type TResolveDomainEdgesFn } from './common/index.ts';
import { PrincipalPolicyEdges, type TPrincipalPolicyRow } from './policy-edges.ts';

/**
 * Filtered casbin adapter for the scoped RBAC model: loads ONE principal's edges (role assignments,
 * memberships, grants) plus the shared structural hierarchy trees as casbin lines. Read-only.
 *
 * EVERY branch below must select by `variant = <known value>` or `variant IN (<known values>)`.
 * Never `variant NOT IN (...)`, and never a bare select that classifies afterwards. Applications
 * store their own edge kinds in this same table (declared via `extraVariants`), and an exclusion
 * filter would sweep those unknown rows into a branch that has no idea what they mean. The current
 * shape makes an undeclared variant inert, which is what makes sharing the table safe.
 */
export class ScopedCasbinAdapter extends BaseFilteredAdapter<ICasbinPolicyFilter> {
  protected readonly entities: IScopedCasbinEntities;
  protected readonly customGrantExpander: CustomGrantExpander;
  protected readonly resolveDomainEdges?: TResolveDomainEdgesFn;

  constructor(opts: {
    dataSource: ICasbinPolicySource;
    entities: IScopedCasbinEntities;
    resolveDomainEdges?: TResolveDomainEdgesFn;
  }) {
    super({ scope: ScopedCasbinAdapter.name, dataSource: opts.dataSource });
    ScopedCasbinSoftDelete.assert({
      scope: ScopedCasbinAdapter.name,
      softDelete: opts.entities.softDelete,
    });
    this.entities = opts.entities;
    this.resolveDomainEdges = opts.resolveDomainEdges;
    this.customGrantExpander = new CustomGrantExpander({
      dataSource: opts.dataSource,
      entities: { permission: opts.entities.permission, softDelete: opts.entities.softDelete },
    });
  }

  /**
   * One wave: the principal-scoped CTE and the merged structural-edges query are issued together -
   * the role closure resolves in SQL, so neither waits on the other. Both sit in one `Promise.all`,
   * so whichever fails first is thrown and a later failure still has a handler.
   */
  async loadFilteredPolicy(model: Model, filter: ICasbinPolicyFilter): Promise<void> {
    const [principalLines, structuralEdges] = await Promise.all([
      this.buildPrincipalLines({ principal: filter.principal }),
      this.queryEdgePolicies(),
    ]);
    const { lines, hookLines } = principalLines;

    await this.loadLines({ model, lines: [...lines, ...structuralEdges, ...hookLines] });
  }

  /**
   * The lines of the principal's own rows, and the hook's. `resolveDomainEdges` needs the domain
   * closure the principal-scoped CTE produces, so it starts after that query.
   */
  protected async buildPrincipalLines(opts: {
    principal: { type: string; id: IdType };
  }): Promise<{ lines: string[]; hookLines: string[] }> {
    const { principal } = opts;
    const { principals } = this.entities;
    const principalRows = await this.queryPrincipalPolicies({ principal });

    const lines: string[] = [];
    const directGrants: TGrantRow[] = [];
    const roleGrants: TGrantRow[] = [];
    const domainClosure = new Set<string>();

    for (const row of principalRows) {
      switch (row.edge) {
        case PrincipalPolicyEdges.ROLE_EDGE: {
          lines.push(
            `${AuthorizationPolicyVariants.ROLE_INHERITS.rule}, ${principals.role}_${row.subjectId}, ${principals.role}_${row.targetId}, *`,
          );
          break;
        }

        case PrincipalPolicyEdges.ROLE_GRANT: {
          roleGrants.push(row);
          break;
        }

        case PrincipalPolicyEdges.DOMAIN_EDGE: {
          lines.push(
            `${AuthorizationPolicyVariants.DOMAIN_INHERITS.rule}, ${row.subjectId}, ${row.targetId}`,
          );
          // Both ends are, by construction, members of the principal's domain_closure CTE.
          domainClosure.add(String(row.subjectId));
          domainClosure.add(String(row.targetId));
          break;
        }

        default: {
          if (row.variant === AuthorizationPolicyVariants.JOIN_DOMAIN.action) {
            domainClosure.add(`${row.targetType}_${row.targetId}`);
          }

          this.collectDirectRow({ row, principal, lines, directGrants });
          break;
        }
      }
    }

    const [hookLines, directLines, roleLines] = await Promise.all([
      this.resolveDomainEdgeLines({ principal, domains: [...domainClosure] }),
      this.buildGrantLines({ subjectType: principal.type, rows: directGrants }),
      this.buildGrantLines({ subjectType: principals.role, rows: roleGrants }),
    ]);

    return { lines: [...lines, ...directLines, ...roleLines], hookLines };
  }

  /** Route one `direct` row to its casbin line, or to the grant batch. */
  protected collectDirectRow(opts: {
    row: TPrincipalPolicyRow;
    principal: { type: string; id: IdType };
    lines: string[];
    directGrants: TGrantRow[];
  }): void {
    const { row, principal, lines, directGrants } = opts;
    const { principals } = this.entities;

    switch (row.variant) {
      case AuthorizationPolicyVariants.ASSIGN_ROLE.action: {
        lines.push(
          `${AuthorizationPolicyVariants.ASSIGN_ROLE.rule}, ${principal.type}_${principal.id}, ${principals.role}_${row.targetId}, ${row.domain ?? '*'}`,
        );
        break;
      }

      case AuthorizationPolicyVariants.JOIN_DOMAIN.action: {
        lines.push(
          `${AuthorizationPolicyVariants.JOIN_DOMAIN.rule}, ${principal.type}_${principal.id}, ${row.targetType}_${row.targetId}`,
        );
        break;
      }

      case AuthorizationPolicyVariants.GRANT.action: {
        directGrants.push(row);
        break;
      }

      default: {
        this.logger
          .for(this.collectDirectRow.name)
          .error('Unexpected variant in the direct branch | variant: %s', row.variant);
        break;
      }
    }
  }

  /**
   * Calls the `resolveDomainEdges` hook, if supplied, and turns its edges into `g3` lines using
   * the same shape the DOMAIN_EDGE branch emits. A throwing hook fails the load: without an edge a
   * DENY declared at a parent domain does not match, so a partial line set can grant what the full
   * one refuses, and it would be cached.
   */
  protected async resolveDomainEdgeLines(opts: {
    principal: { type: string; id: IdType };
    domains: string[];
  }): Promise<string[]> {
    if (!this.resolveDomainEdges) {
      return [];
    }

    const edges = await this.resolveDomainEdges(opts);

    return edges.map((edge) => {
      return `${AuthorizationPolicyVariants.DOMAIN_INHERITS.rule}, ${edge.child}, ${edge.parent}`;
    });
  }

  /** Schema for a table, defaulting to `public`. */
  protected schemaOf(table: { schemaName?: string }): string {
    return table.schemaName ?? DEFAULT_SCHEMA;
  }

  /** The casbin domain token, built from the stored pair - one expression for every SELECT so they cannot drift. NULL reaches `buildGrantLines` as `ANY_MEMBER`. The alias is emitted raw for the same reason as in `softDeleteClause`: quoting folds it to a different case than the unquoted FROM alias. */
  protected domainTokenSelection(opts: { alias: string }): SQL {
    const column = (name: string) => {
      return sql`${sql.raw(opts.alias)}.${sql.identifier(name)}`;
    };

    const domainType = column('domain_type');
    const domainId = column('domain_id');

    return sql`CASE
      WHEN ${domainType} IS NULL THEN NULL
      WHEN ${domainId} IS NULL THEN ${domainType}
      ELSE ${domainType} || '_' || ${domainId}::text
    END AS "domain"`;
  }

  /** Schema-qualified table reference (`"<schema>"."<table>"`) for use after FROM/JOIN with an alias. */
  protected qualifiedTable(opts: { table: { schemaName?: string; tableName: string } }): SQL {
    const { table } = opts;

    return sql`${sql.identifier(this.schemaOf(table))}.${sql.identifier(table.tableName)}`;
  }

  /** `AND <alias>.<col> IS NULL` when soft-delete is on, else empty. The alias is emitted raw to match the unquoted FROM alias - quoting folds it to a different case and breaks the join. */
  protected softDeleteClause(opts: { alias: string }): SQL {
    return ScopedCasbinSoftDelete.clause({
      scope: ScopedCasbinAdapter.name,
      softDelete: this.entities.softDelete,
      alias: opts.alias,
    });
  }

  /** Soft-deleted permissions stay out of the join for an allow, not for a deny: deleting a permission must not lift a refusal. */
  protected grantPermissionClause(): SQL {
    const live = this.softDeleteClause({ alias: 'permission' });

    return sql` AND ((policyDefinition.effect IS NOT NULL AND lower(trim(policyDefinition.effect::text)) <> ${AuthorizationDecisions.ALLOW}) OR (TRUE${live}))`;
  }

  /** An allow row that cannot be read is skipped with a log. A deny row refuses the whole load: dropped, a wider allow would win. */
  protected refuseOrSkip(opts: { row: TGrantRow; reason: string; args?: unknown[] }): void {
    const { row, reason, args = [] } = opts;
    this.logger.for(this.buildGrantLines.name).error(reason, ...args);

    if (GrantEffect.isDeny(row.effect)) {
      throw GrantEffect.refusal({ grantId: row.grantId });
    }
  }

  /** One statement for everything scoped to a principal: its own edges, the role_inherits edges reachable from its roles, and the grants of that closure. `UNION` in the recursive term is what terminates a cyclic role graph. */
  protected async queryPrincipalPolicies(opts: {
    principal: { type: string; id: IdType };
  }): Promise<TPrincipalPolicyRow[]> {
    const { policyDefinition, permission, principals, domainTypes } = this.entities;
    const policyDefinitionTable = this.qualifiedTable({ table: policyDefinition });
    const permissionTable = this.qualifiedTable({ table: permission });
    const { principal } = opts;

    const metadataColumnName = policyDefinition.metadata?.columnName;
    const metadataSelection = metadataColumnName
      ? sql`, policyDefinition.${sql.identifier(metadataColumnName)} AS "metadata"`
      : sql.empty();
    const metadataNull = metadataColumnName ? sql`, NULL::jsonb AS "metadata"` : sql.empty();

    const domainTypeList = sql.join(
      domainTypes.map((domainType) => {
        return sql`${domainType}`;
      }),
      sql`, `,
    );

    const rows = await this.query<TPrincipalPolicyRow>({
      statement: sql`
      WITH RECURSIVE role_closure AS (
        SELECT policyDefinition.target_id AS role_id
        FROM ${policyDefinitionTable} policyDefinition
        WHERE policyDefinition.variant = ${AuthorizationPolicyVariants.ASSIGN_ROLE.action}
          AND policyDefinition.subject_type = ${principal.type}
          AND policyDefinition.subject_id = ${principal.id}
          AND policyDefinition.target_type = ${principals.role}${this.softDeleteClause({ alias: 'policyDefinition' })}

        UNION

        SELECT policyDefinition.target_id
        FROM ${policyDefinitionTable} policyDefinition
          JOIN role_closure ON policyDefinition.subject_id = role_closure.role_id
        WHERE policyDefinition.variant = ${AuthorizationPolicyVariants.ROLE_INHERITS.action}${this.softDeleteClause({ alias: 'policyDefinition' })}
      ),

      domain_closure AS (
        SELECT policyDefinition.target_type AS dom_type, policyDefinition.target_id AS dom_id
        FROM ${policyDefinitionTable} policyDefinition
        WHERE policyDefinition.variant = ${AuthorizationPolicyVariants.JOIN_DOMAIN.action}
          AND policyDefinition.subject_type = ${principal.type}
          AND policyDefinition.subject_id = ${principal.id}
          AND policyDefinition.target_type IN (${domainTypeList})${this.softDeleteClause({ alias: 'policyDefinition' })}

        UNION

        SELECT policyDefinition.target_type, policyDefinition.target_id
        FROM ${policyDefinitionTable} policyDefinition
          JOIN domain_closure ON policyDefinition.subject_type = domain_closure.dom_type
                             AND policyDefinition.subject_id = domain_closure.dom_id
        WHERE policyDefinition.variant = ${AuthorizationPolicyVariants.DOMAIN_INHERITS.action}${this.softDeleteClause({ alias: 'policyDefinition' })}
      )

      SELECT
        ${PrincipalPolicyEdges.DIRECT}::text AS "edge",
        policyDefinition.variant,
        policyDefinition.subject_id::text AS "subjectId",
        policyDefinition.target_type AS "targetType",
        policyDefinition.target_id::text AS "targetId",
        policyDefinition.action,
        policyDefinition.effect,
        policyDefinition.id::text AS "grantId",
        ${this.domainTokenSelection({ alias: 'policyDefinition' })},
        permission.code AS "objectCode",
        permission.subject AS "objectSubject",
        permission.method AS "objectMethod"${metadataSelection}
      FROM ${policyDefinitionTable} policyDefinition
        LEFT JOIN ${permissionTable} permission
          ON policyDefinition.target_id = permission.id${this.grantPermissionClause()}
      WHERE policyDefinition.subject_type = ${principal.type}
        AND policyDefinition.subject_id = ${principal.id}
        AND policyDefinition.variant IN (
          ${AuthorizationPolicyVariants.ASSIGN_ROLE.action},
          ${AuthorizationPolicyVariants.JOIN_DOMAIN.action},
          ${AuthorizationPolicyVariants.GRANT.action}
        )
        AND (
          policyDefinition.variant <> ${AuthorizationPolicyVariants.JOIN_DOMAIN.action}
          OR policyDefinition.target_type IN (${domainTypeList})
        )${this.softDeleteClause({ alias: 'policyDefinition' })}

      UNION ALL

      SELECT
        ${PrincipalPolicyEdges.ROLE_EDGE}::text AS "edge",
        policyDefinition.variant,
        policyDefinition.subject_id::text AS "subjectId",
        policyDefinition.target_type AS "targetType",
        policyDefinition.target_id::text AS "targetId",
        NULL AS "action",
        NULL AS "effect",
        NULL AS "grantId",
        NULL AS "domain",
        NULL AS "objectCode",
        NULL AS "objectSubject",
        NULL AS "objectMethod"${metadataNull}
      FROM ${policyDefinitionTable} policyDefinition
        JOIN role_closure ON policyDefinition.subject_id = role_closure.role_id
      WHERE policyDefinition.variant = ${AuthorizationPolicyVariants.ROLE_INHERITS.action}${this.softDeleteClause({ alias: 'policyDefinition' })}

      UNION ALL

      SELECT
        ${PrincipalPolicyEdges.ROLE_GRANT}::text AS "edge",
        policyDefinition.variant,
        policyDefinition.subject_id::text AS "subjectId",
        policyDefinition.target_type AS "targetType",
        policyDefinition.target_id::text AS "targetId",
        policyDefinition.action,
        policyDefinition.effect,
        policyDefinition.id::text AS "grantId",
        ${this.domainTokenSelection({ alias: 'policyDefinition' })},
        permission.code AS "objectCode",
        permission.subject AS "objectSubject",
        permission.method AS "objectMethod"${metadataSelection}
      FROM ${policyDefinitionTable} policyDefinition
        JOIN role_closure ON policyDefinition.subject_id = role_closure.role_id
        LEFT JOIN ${permissionTable} permission
          ON policyDefinition.target_id = permission.id${this.grantPermissionClause()}
      WHERE policyDefinition.variant = ${AuthorizationPolicyVariants.GRANT.action}
        AND policyDefinition.subject_type = ${principals.role}${this.softDeleteClause({ alias: 'policyDefinition' })}

      UNION ALL

      SELECT
        ${PrincipalPolicyEdges.DOMAIN_EDGE}::text AS "edge",
        policyDefinition.variant,
        policyDefinition.subject_type || '_' || policyDefinition.subject_id::text AS "subjectId",
        NULL AS "targetType",
        policyDefinition.target_type || '_' || policyDefinition.target_id::text AS "targetId",
        NULL AS "action",
        NULL AS "effect",
        NULL AS "grantId",
        NULL AS "domain",
        NULL AS "objectCode",
        NULL AS "objectSubject",
        NULL AS "objectMethod"${metadataNull}
      FROM ${policyDefinitionTable} policyDefinition
        JOIN domain_closure ON policyDefinition.subject_type = domain_closure.dom_type
                           AND policyDefinition.subject_id = domain_closure.dom_id
      WHERE policyDefinition.variant = ${AuthorizationPolicyVariants.DOMAIN_INHERITS.action}${this.softDeleteClause({ alias: 'policyDefinition' })}
    `,
    });

    return rows;
  }

  /** Turn fetched grant rows into casbin lines. Shared by the direct and role-closure branches. */
  protected async buildGrantLines(opts: {
    subjectType: string;
    rows: TGrantRow[];
  }): Promise<string[]> {
    const { subjectType, rows } = opts;
    const metadataColumnName = this.entities.policyDefinition.metadata?.columnName;

    const lines: string[] = [];
    const customRows: TCustomGrantRow[] = [];

    for (const row of rows) {
      // Casbin compares the effect as written, so only the exact `deny` refuses anything.
      if (GrantEffect.isDeny(row.effect) && row.effect !== AuthorizationDecisions.DENY) {
        this.refuseOrSkip({
          row,
          reason: 'Grant row effect is neither "allow" nor exactly "deny" | subject: %s_%s',
          args: [subjectType, row.subjectId],
        });
      }

      if (GrantEffect.isMisspelledAllow(row.effect)) {
        this.logger
          .for(this.buildGrantLines.name)
          .error(
            'Grant row effect is not written exactly as "allow" - it may confer nothing | subject: %s_%s',
            subjectType,
            row.subjectId,
          );
      }

      if (!row.objectCode) {
        this.refuseOrSkip({
          row,
          reason:
            'Skipping grant row whose permission did not resolve - the target is missing or soft-deleted | subject: %s_%s',
          args: [subjectType, row.subjectId],
        });
        continue;
      }

      const domain = row.domain ?? AuthorizationDomainScopes.ANY_MEMBER;
      const effect = row.effect ?? AuthorizationDecisions.ALLOW;
      const parsed = metadataColumnName
        ? GrantBuilder.getInstance().parseCustomGrantMetadata({ metadata: row.metadata })
        : null;
      const isCustomAction = row.action === AuthorizationActions.CUSTOM;
      const isCustomRow = isCustomAction || Boolean(parsed);

      if (!isCustomRow && !row.action) {
        this.refuseOrSkip({
          row,
          reason:
            'Skipping grant row with no action - the permission it should confer is silently missing | subject: %s_%s | object: %s',
          args: [subjectType, row.subjectId, row.objectCode],
        });
        continue;
      }

      if (!isCustomRow) {
        lines.push(
          `${AuthorizationPolicyVariants.GRANT.rule}, ${subjectType}_${row.subjectId}, ${domain}, ${row.objectCode}, ${row.action}, ${effect}`,
        );
        continue;
      }

      if (!row.objectSubject || !row.objectMethod) {
        this.refuseOrSkip({
          row,
          reason:
            'Skipping custom grant row whose subject or method did not resolve - the target is missing or soft-deleted | subject: %s_%s | object: %s',
          args: [subjectType, row.subjectId, row.objectCode],
        });
        continue;
      }

      const rejection = this.customGrantExpander.rejectCustomRow({
        row: {
          subjectId: row.subjectId,
          objectCode: row.objectCode,
          objectMethod: row.objectMethod,
        },
        parsed,
        isCustomAction,
        metadataColumnName,
      });

      if (rejection) {
        this.refuseOrSkip({ row, reason: rejection });
        continue;
      }

      customRows.push({
        subjectId: row.subjectId,
        grantId: row.grantId,
        objectSubject: row.objectSubject,
        ops: parsed!.ops,
        domain,
        effect,
      });
    }

    const expanded = await this.customGrantExpander.expandCustomGrants({ subjectType, customRows });

    for (const rejection of expanded.rejections) {
      this.logger.for(this.buildGrantLines.name).error(rejection);
    }

    lines.push(...expanded.lines);

    return lines;
  }

  /** The two code-fixed structural trees only (`g4` resource, `g5` action) - constant regardless of tenant count. Domain edges (`g3`) grow with the domain count, so they are principal-scoped in {@link queryPrincipalPolicies} instead. */
  protected async queryEdgePolicies(): Promise<string[]> {
    const { policyDefinition, permission } = this.entities;
    const policyDefinitionTable = this.qualifiedTable({ table: policyDefinition });
    const permissionTable = this.qualifiedTable({ table: permission });

    const rows = await this.query<{ rel: string; child: string; parent: string }>({
      statement: sql`
      SELECT
        ${AuthorizationPolicyVariants.RESOURCE_INHERITS.rule} AS "rel",
        child_permission.code AS "child",
        parent_permission.code AS "parent"
      FROM ${policyDefinitionTable} policyDefinition
        INNER JOIN ${permissionTable} child_permission ON policyDefinition.subject_id = child_permission.id
        INNER JOIN ${permissionTable} parent_permission ON policyDefinition.target_id = parent_permission.id
      WHERE policyDefinition.variant = ${AuthorizationPolicyVariants.RESOURCE_INHERITS.action}${this.softDeleteClause({ alias: 'policyDefinition' })}

      UNION ALL

      SELECT
        ${AuthorizationPolicyVariants.ACTION_INHERITS.rule} AS "rel",
        policyDefinition.subject_id::text AS "child",
        policyDefinition.target_id::text AS "parent"
      FROM ${policyDefinitionTable} policyDefinition
      WHERE policyDefinition.variant = ${AuthorizationPolicyVariants.ACTION_INHERITS.action}${this.softDeleteClause({ alias: 'policyDefinition' })}
    `,
    });

    return rows.map((row) => {
      return `${row.rel}, ${row.child}, ${row.parent}`;
    });
  }
}
