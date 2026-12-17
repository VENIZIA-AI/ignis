import 'dotenv-flow/config';

import { AppEnvs, Parser } from '@venizia/ignis-helpers';
import { defineConfig } from 'drizzle-kit';

// dotenv-flow loads the .env files, also where drizzle-kit runs under Node.
export default defineConfig({
  dialect: 'postgresql',
  out: './migration',
  schema: './src/migration-schema.ts',
  dbCredentials: {
    host:
      Parser.blankToUndefined({
        input: AppEnvs.get('APP_ENV_POSTGRES_HOST'),
      }) ?? '127.0.0.1',
    port: AppEnvs.get('APP_ENV_POSTGRES_PORT', {
      transform: (raw) => {
        return Parser.toNumber({ input: raw });
      },
      defaultValue: 5432,
    }),
    database:
      Parser.blankToUndefined({
        input: AppEnvs.get('APP_ENV_POSTGRES_DATABASE'),
      }) ?? 'postgres',
    user:
      Parser.blankToUndefined({
        input: AppEnvs.get('APP_ENV_POSTGRES_USERNAME'),
      }) ?? 'postgres',
    password:
      Parser.blankToUndefined({
        input: AppEnvs.get('APP_ENV_POSTGRES_PASSWORD'),
      }) ?? 'password',
    ssl: false,
  },
});
