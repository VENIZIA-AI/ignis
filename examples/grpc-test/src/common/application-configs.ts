import { EnvKeys } from '@/common/env-keys';
import { ControllerTransports, type IApplicationConfigs } from '@venizia/ignis';
import { AppEnvs, Parser } from '@venizia/ignis-helpers';

/** The configuration `src/index.ts` and the end-to-end test share. */
export class ApplicationConfigs {
  /** `transports` is what turns the gRPC branch on: without `GRPC` the controller is never mounted. */
  static build(opts: { port: number }): IApplicationConfigs & { port: number } {
    return {
      port: opts.port,
      path: { base: '/api', isStrict: false },
      transports: [ControllerTransports.REST, ControllerTransports.GRPC],
      // The same wait on the application port as on the native one (`GrpcNativeSettings`).
      server: {
        shutdownTimeout: AppEnvs.get(EnvKeys.APP_ENV_GRPC_SHUTDOWN_TIMEOUT_MS, {
          transform: (raw) => {
            return Parser.toNumber({ input: raw });
          },
          defaultValue: 5_000,
        }),
      },
    };
  }
}
