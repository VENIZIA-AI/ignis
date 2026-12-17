// Smoke test: boots the real application against the docker compose Postgres and Redis, signs in,
// calls one CRUD route with each credential, and checks that Casbin answers 403 for a user without
// the grant. It skips when the services are not up: run `docker compose up -d` first.
import { z } from '@hono/zod-openapi';
import {
  AuthorizationActions,
  AuthorizationDecisions,
  AuthorizationPolicyVariants,
  BindingNamespaces,
  BindingKeys,
} from '@venizia/ignis';
import { AppEnvs, getError, LoggerFactory } from '@venizia/ignis-helpers';
import { UuidV7Generator } from '@venizia/ignis-helpers/uuid';
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { generateKeyPairSync } from 'node:crypto';
import path from 'node:path';
import { Pool } from 'pg';
import { Application, beConfigs } from '../application';
import { Organization, Permission, Role } from '../models/entities';
import {
  ConfigurationRepository,
  OrganizationRepository,
  PermissionRepository,
  PolicyDefinitionRepository,
  RoleRepository,
  UserRepository,
} from '../repositories';

const HOST = '127.0.0.1';
const POSTGRES_PORT = 15434;
const REDIS_PORT = 16382;

// The docker-compose.yml services. The key pair exists only for this run.
const keyPair = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const TEST_ENV = {
  APP_ENV_RUN_REPOSITORY_TESTS: 'false',
  APP_ENV_POSTGRES_HOST: HOST,
  APP_ENV_POSTGRES_PORT: String(POSTGRES_PORT),
  APP_ENV_POSTGRES_USERNAME: 'postgres',
  APP_ENV_POSTGRES_PASSWORD: 'password',
  APP_ENV_POSTGRES_DATABASE: 'vert',
  APP_ENV_AUTHORZ_REDIS_HOST: HOST,
  APP_ENV_AUTHORZ_REDIS_PORT: String(REDIS_PORT),
  APP_ENV_AUTHORZ_REDIS_PASSWORD: '',
  APP_ENV_AUTHORZ_REDIS_DB: '8',
  APP_ENV_JWT_EXPIRES_IN: '3600',
  APP_ENV_JWKS_ALGORITHM: 'ES256',
  APP_ENV_JWKS_KID: 'vert-smoke',
  APP_ENV_JWKS_KEY_DRIVER: 'text',
  APP_ENV_JWKS_KEY_FORMAT: 'pem',
  APP_ENV_JWKS_PRIVATE_KEY: keyPair.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
  APP_ENV_JWKS_PUBLIC_KEY: keyPair.publicKey.export({ type: 'spki', format: 'pem' }).toString(),
};

const isListening = async (opts: { port: number }) => {
  try {
    const socket = await Bun.connect({
      hostname: HOST,
      port: opts.port,
      socket: { data: () => {} },
    });
    socket.end();

    return true;
  } catch (error) {
    LoggerFactory.getLogger(['smoke']).info(
      'nothing listens on port %d | Error: %s',
      opts.port,
      (error as Error).message,
    );

    return false;
  }
};

const SignInResponse = z.object({ userId: z.string(), token: z.object({ value: z.string() }) });
const ConfigurationResponse = z.object({ data: z.object({ id: z.string(), code: z.string() }) });

// Bun awaits an async describe callback before it collects the tests, so the probe can gate skipIf.
describe('vert', async () => {
  const isPostgresUp = await isListening({ port: POSTGRES_PORT });
  let isRedisUp = false;

  if (isPostgresUp) {
    const redisProbe = await isListening({ port: REDIS_PORT });
    isRedisUp = redisProbe;
  }

  const servicesUp = isPostgresUp && isRedisUp;

  describe.skipIf(!servicesUp)('against docker compose', () => {
    const suffix = UuidV7Generator.generate().slice(-12);
    const password = 'smoke-password';
    const reader = `reader_${suffix}`;
    const outsider = `outsider_${suffix}`;
    const configurationCode = `SMOKE_${suffix}`;

    let application: Application;
    let baseUrl = '';

    const repository = <T>(opts: { name: string }) => {
      return application.get<T>({
        key: BindingKeys.build<unknown>({
          namespace: BindingNamespaces.REPOSITORY,
          key: opts.name,
        }),
      });
    };

    const post = (opts: { path: string; body: object; headers?: Record<string, string> }) => {
      return fetch(`${baseUrl}${opts.path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...opts.headers },
        body: JSON.stringify(opts.body),
      });
    };

    /** Each test signs in for itself, so `bun test -t` can run any single test on its own. */
    const signIn = async (opts: { username: string }) => {
      const response = await post({
        path: '/auth/sign-in',
        body: {
          identifier: { scheme: 'username', value: opts.username },
          credential: { scheme: 'basic', value: password },
        },
      });
      expect(response.status).toBe(200);
      const signInBody = await response.json();

      return SignInResponse.parse(signInBody).token.value;
    };

    const bearer = (opts: { username: string }) => {
      return signIn(opts).then((token) => {
        return { authorization: `Bearer ${token}` };
      });
    };

    /** One organization, one role granted read:configuration in it, and the reader assigned to it. */
    const seedGrant = async (opts: { userId: string }) => {
      const permissions = repository<PermissionRepository>({ name: PermissionRepository.name });
      const existing = await permissions.findOne({ filter: { where: { code: 'configuration' } } });
      let permission = existing;

      if (!permission) {
        const created = await permissions.create({
          data: {
            code: 'configuration',
            name: 'Read Configuration',
            subject: 'configuration',
            action: AuthorizationActions.READ,
            method: 'GET',
            scope: 'global',
          },
        });
        permission = created.data;
      }

      const { data: organization } = await repository<OrganizationRepository>({
        name: OrganizationRepository.name,
      }).create({ data: { identifier: `org_${suffix}`, name: 'Smoke Org' } });
      const { data: role } = await repository<RoleRepository>({ name: RoleRepository.name }).create(
        {
          data: { identifier: `role_${suffix}`, name: 'Smoke Reader', priority: 10 },
        },
      );

      const domain = { domainType: Organization.name, domainId: organization.id };
      await repository<PolicyDefinitionRepository>({
        name: PolicyDefinitionRepository.name,
      }).createAll({
        data: [
          {
            ...domain,
            variant: AuthorizationPolicyVariants.ASSIGN_ROLE.action,
            subjectType: 'user',
            subjectId: opts.userId,
            targetType: Role.name,
            targetId: role.id,
          },
          {
            ...domain,
            variant: AuthorizationPolicyVariants.GRANT.action,
            subjectType: Role.name,
            subjectId: role.id,
            targetType: Permission.name,
            targetId: permission.id,
            action: AuthorizationActions.READ,
            effect: AuthorizationDecisions.ALLOW,
          },
        ],
      });

      return { organizationId: organization.id, roleId: role.id };
    };

    let seeded = { organizationId: '', roleId: '' };

    beforeAll(async () => {
      AppEnvs.merge({ envs: TEST_ENV });

      const pool = new Pool({
        host: HOST,
        port: POSTGRES_PORT,
        user: TEST_ENV.APP_ENV_POSTGRES_USERNAME,
        password: TEST_ENV.APP_ENV_POSTGRES_PASSWORD,
        database: TEST_ENV.APP_ENV_POSTGRES_DATABASE,
      });
      await migrate(drizzle({ client: pool }), {
        migrationsFolder: path.join(__dirname, '../../migration'),
      });
      await pool.end();

      application = new Application({
        scope: 'SmokeTest',
        config: { ...beConfigs, host: HOST, port: 0 },
      });
      application.init();
      await application.start();
      baseUrl = `http://${HOST}:${application.getServerPort()}${beConfigs.path.base}`;

      for (const username of [reader, outsider]) {
        const response = await post({
          path: '/auth/sign-up',
          body: { username, credential: password },
        });
        expect(response.status).toBeLessThan(300);
      }

      const user = await repository<UserRepository>({ name: UserRepository.name }).findByUsername({
        username: reader,
      });

      if (!user) {
        throw getError({ message: '[smoke] The reader was not created by sign-up' });
      }

      const grant = await seedGrant({ userId: user.id });
      seeded = grant;
    });

    afterAll(async () => {
      const policies = repository<PolicyDefinitionRepository>({
        name: PolicyDefinitionRepository.name,
      });
      await policies.deleteBy({ where: { domainId: seeded.organizationId } });
      await repository<RoleRepository>({ name: RoleRepository.name }).deleteById({
        id: seeded.roleId,
      });
      await repository<OrganizationRepository>({ name: OrganizationRepository.name }).deleteById({
        id: seeded.organizationId,
      });
      await repository<ConfigurationRepository>({ name: ConfigurationRepository.name }).deleteBy({
        where: { code: configurationCode },
      });
      await repository<UserRepository>({ name: UserRepository.name }).deleteBy({
        where: { username: { inq: [reader, outsider] } },
      });
      await application.stop();
    });

    test('GET /health-check answers', async () => {
      const response = await fetch(`${baseUrl}/health-check`);
      expect(response.status).toBe(200);
    });

    test('POST /auth/sign-in returns a signed token', async () => {
      for (const username of [reader, outsider]) {
        const token = await signIn({ username });
        expect(token.length).toBeGreaterThan(0);
      }
    });

    test('POST /configurations with Basic credentials, then GET it with the JWT', async () => {
      const created = await post({
        path: '/configurations',
        headers: { authorization: `Basic ${btoa(`${reader}:${password}`)}` },
        body: { code: configurationCode, group: 'smoke' },
      });
      expect(created.status).toBe(201);
      const createdBody = await created.json();
      const { data } = ConfigurationResponse.parse(createdBody);

      const readerHeaders = await bearer({ username: reader });
      const read = await fetch(`${baseUrl}/configurations/${data.id}`, {
        headers: readerHeaders,
      });
      expect(read.status).toBe(200);
      const readBody = await read.json();
      expect(ConfigurationResponse.parse(readBody).data.code).toBe(configurationCode);

      const anonymous = await fetch(`${baseUrl}/configurations/${data.id}`);
      expect(anonymous.status).toBe(401);
    });

    test('Casbin allows the reader and forbids the outsider', async () => {
      const routeUrl = `${baseUrl}/authz-example/configurations`;

      const readerHeaders = await bearer({ username: reader });
      const allowed = await fetch(routeUrl, { headers: readerHeaders });
      expect(allowed.status).toBe(200);

      const outsiderHeaders = await bearer({ username: outsider });
      const forbidden = await fetch(routeUrl, { headers: outsiderHeaders });
      expect(forbidden.status).toBe(403);
    });

    test("POST /auth/change-password refuses to change another user's password", async () => {
      const target = await repository<UserRepository>({ name: UserRepository.name }).findByUsername(
        { username: outsider },
      );

      if (!target) {
        throw getError({ message: '[smoke] The outsider was not created by sign-up' });
      }

      const readerHeaders = await bearer({ username: reader });
      const response = await post({
        path: '/auth/change-password',
        headers: readerHeaders,
        body: {
          scheme: 'basic',
          oldCredential: password,
          newCredential: 'smoke-password-2',
          userId: target.id,
        },
      });
      expect(response.status).toBe(403);
    });
  });
});
