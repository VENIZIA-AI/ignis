import type { IAuthUser } from '../../authenticate/common/types/index.ts';

/** The role names of a user, whether its roles are strings or objects with an identifier, a name or an id. */
export const extractUserRoles = (opts: { user: IAuthUser }): string[] => {
  const { roles } = opts.user;

  if (!Array.isArray(roles)) {
    return [];
  }

  return roles.map((role: string | { identifier?: string; name?: string; id?: unknown }) => {
    if (typeof role === 'string') {
      return role;
    }

    return role.identifier ?? role.name ?? String(role.id ?? '');
  });
};
