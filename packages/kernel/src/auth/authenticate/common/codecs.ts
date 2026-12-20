import { HTTP } from '@venizia/ignis-helpers/common';
import { getError, Parser } from '@venizia/ignis-helpers/core';
import type { IPayloadFieldCodec, TJWTTokenRole } from './types/index.ts';

/** Ready-made payload field codecs, plus `build` to define one. A codec turns one JWT payload field into a string and back so it can ride through the encrypted payload envelope. */
export class AuthenticationFieldCodecs {
  static readonly ROLES_CODEC: IPayloadFieldCodec<TJWTTokenRole[]> = {
    key: 'roles',
    serialize(opts) {
      const roles = opts.value.map((role) => {
        // The application's own role data is wrong, not the request of a client.
        const names: Array<[string, unknown]> = [
          ['id', role.id],
          ['identifier', role.identifier],
        ];
        const split = names.find(([, value]) => {
          return String(value).includes('|');
        });

        if (split) {
          throw getError({
            statusCode: HTTP.ResultCodes.RS_5.InternalServerError,
            message: `[ROLES_CODEC] The ${split[0]} of a role cannot hold the separator "|"`,
          });
        }

        if (!Number.isInteger(role.priority)) {
          throw getError({
            statusCode: HTTP.ResultCodes.RS_5.InternalServerError,
            message: `[ROLES_CODEC] The priority of a role must be a whole number | identifier: ${role.identifier}`,
          });
        }

        return `${role.id}|${role.identifier}|${role.priority}`;
      });

      return JSON.stringify(roles);
    },
    deserialize(opts) {
      const roles: unknown = JSON.parse(opts.raw);

      const refuse = () => {
        return getError({
          statusCode: HTTP.ResultCodes.RS_4.Unauthorized,
          message: '[ROLES_CODEC] The roles field is not a list of id|identifier|priority strings',
        });
      };

      if (!Array.isArray(roles)) {
        throw refuse();
      }

      return roles.map((role) => {
        const parts = typeof role === 'string' ? role.split('|') : [];

        if (parts.length !== 3) {
          throw refuse();
        }

        const [id, identifier, text] = parts;
        // The refusal carries no cause: the error of the read quotes the value, which is token content.
        const priority = Parser.toNumber({
          input: text,
          orElse: () => {
            throw refuse();
          },
        });

        if (!Number.isInteger(priority)) {
          throw refuse();
        }

        return { id, identifier, priority };
      });
    },
  };

  /** Builds a single payload field codec. */
  static build<T = unknown>(opts: {
    key: string;
    serialize: IPayloadFieldCodec<T>['serialize'];
    deserialize: IPayloadFieldCodec<T>['deserialize'];
  }): IPayloadFieldCodec<T> {
    return {
      key: opts.key,
      serialize: opts.serialize,
      deserialize: opts.deserialize,
    };
  }
}
