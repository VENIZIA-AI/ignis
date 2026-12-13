import { describe, test, expect } from 'bun:test';
import {
  Authorization,
  AuthorizationActions,
  AuthorizationDecisions,
  AuthorizeBindingKeys,
} from '@venizia/ignis-kernel';

describe('Authorization Constants', () => {
  describe('AuthorizationActions', () => {
    test('should define all standard CRUD actions', () => {
      expect(AuthorizationActions.CREATE).toBe('create');
      expect(AuthorizationActions.READ).toBe('read');
      expect(AuthorizationActions.UPDATE).toBe('update');
      expect(AuthorizationActions.DELETE).toBe('delete');
      expect(AuthorizationActions.EXECUTE).toBe('execute');
    });

    test('should validate known actions', () => {
      expect(AuthorizationActions.isValid('create')).toBe(true);
      expect(AuthorizationActions.isValid('read')).toBe(true);
      expect(AuthorizationActions.isValid('update')).toBe(true);
      expect(AuthorizationActions.isValid('delete')).toBe(true);
      expect(AuthorizationActions.isValid('execute')).toBe(true);
    });

    test('should reject unknown actions', () => {
      expect(AuthorizationActions.isValid('unknown')).toBe(false);
      expect(AuthorizationActions.isValid('')).toBe(false);
      expect(AuthorizationActions.isValid('CREATE')).toBe(false);
      expect(AuthorizationActions.isValid('superpower')).toBe(false);
    });

    test('should accept the coarse lattice tiers (manage / write)', () => {
      expect(AuthorizationActions.isValid('manage')).toBe(true);
      expect(AuthorizationActions.isValid('write')).toBe(true);
    });

    test('should hold the three decisions', () => {
      expect(AuthorizationActions.SCHEME_SET.size).toBe(8);
    });

    test('should reject whitespace-only actions', () => {
      expect(AuthorizationActions.isValid(' ')).toBe(false);
      expect(AuthorizationActions.isValid('\t')).toBe(false);
      expect(AuthorizationActions.isValid('\n')).toBe(false);
    });

    test('should reject actions with leading/trailing spaces', () => {
      expect(AuthorizationActions.isValid(' create')).toBe(false);
      expect(AuthorizationActions.isValid('create ')).toBe(false);
      expect(AuthorizationActions.isValid(' create ')).toBe(false);
    });
  });

  describe('AuthorizationDecisions', () => {
    test('should define all decision types', () => {
      expect(AuthorizationDecisions.ALLOW).toBe('allow');
      expect(AuthorizationDecisions.DENY).toBe('deny');
      expect(AuthorizationDecisions.ABSTAIN).toBe('abstain');
    });

    test('should validate known decisions', () => {
      expect(AuthorizationDecisions.isValid('allow')).toBe(true);
      expect(AuthorizationDecisions.isValid('deny')).toBe(true);
      expect(AuthorizationDecisions.isValid('abstain')).toBe(true);
    });

    test('should reject unknown decisions', () => {
      expect(AuthorizationDecisions.isValid('reject')).toBe(false);
      expect(AuthorizationDecisions.isValid('')).toBe(false);
    });

    test('should hold the three decisions', () => {
      expect(AuthorizationDecisions.values()).toHaveLength(3);
    });
  });

  describe('Authorization context keys', () => {
    test('should define context keys', () => {
      expect(Authorization.RULES).toBe('authorization.rules');
      expect(Authorization.SKIP_AUTHORIZATION).toBe('authorization.skip');
      expect(Authorization.GUARDED).toBe('authorization.guarded');
      expect(Authorization.ENFORCER).toBe('authorization.enforcer');
    });
  });

  describe('AuthorizeBindingKeys', () => {
    test('should define all binding keys', () => {
      expect(String(AuthorizeBindingKeys.OPTIONS)).toBe('@app/authorize/options');
      expect(String(AuthorizeBindingKeys.ALWAYS_ALLOW_ROLES)).toBe(
        '@app/authorize/always-allow-roles',
      );
    });
  });
});
