---
title: gRPC troubleshooting
description: Diagnose common IGNIS gRPC symptoms, causes, and fixes
---

# gRPC troubleshooting

Hit an unexpected status code or boot error? Match the symptom below and follow the link to its fix.

## Runtime symptoms

| Symptom | Cause | Fix |
|---|---|---|
| HTTP `404` on every RPC | `ControllerTransports.GRPC` missing, `service` omitted on `@controller`, or wrong URL | Enable `GRPC`, set `service`, call `{base}{controller path}/pkg.Service/Method` |
| HTTP `415` on native client | Native client hit the HTTP/1.1 application port | Call the [native gRPC port](/guides/core-concepts/grpc/ports#turn-on-the-native-grpc-port) |
| `unimplemented` on native port | Path included base/controller prefix, method unimplemented, or non-`POST` | Call `/pkg.Service/Method` with `POST`; pass `.proto` to `grpcurl` |
| HTTP `505` on bidi stream | Application port is HTTP/1.1 | Use the [native gRPC port](/guides/core-concepts/grpc/ports#turn-on-the-native-grpc-port) |
| Stream cut after a few seconds | Public stream hit `server.idleTimeout` | [Raise `idleTimeout` or authenticate](/guides/core-concepts/grpc/bun-limits#quiet-server-streams-are-cut) |
| Every error arrives as `internal` | Non-IGNIS error or 5xx thrown (check server log) | Throw 4xx `getError()` or `ConnectError` ([errors](/guides/core-concepts/grpc/errors#errors-that-answer-internal)) |
| `resource_exhausted` on large payload | Exceeded `limits.maxMessageSize` (5 MiB default) | [Raise `limits.maxMessageSize`](/guides/core-concepts/grpc/configuration#grpc-message-size-limit) |
| `unimplemented` on compressed request | Request compression is off | Disable client compression (`identity`) |
| `unauthenticated` on valid requests | Strategy unregistered (logged at boot) or missing header | [Register the strategy](/guides/core-concepts/grpc/authentication#register-the-authentication-strategy) and send `authorization` |
| Browser CORS failure | Missing CORS config | Set `middlewares.cors` ([browser clients](/guides/core-concepts/grpc/ports#connect-and-grpc-web-clients-on-the-application-port)) |
| Cut at stop or exit code `1` | `stop()` cuts connections at `server.shutdownTimeout + 1 s` (16 s default) | Forward `rpc.signal` and size signal `timeout` ([shutdown](/guides/core-concepts/grpc/shutdown#the-limit-of-the-application-port)) |

## Startup failures

| Message mentions | Cause |
|---|---|
| `"declares no RPC"` | `configs.name` is not on the service descriptor |
| `"is server_streaming, declared unary"` | Decorator disagrees with `.proto` |
| `"two controllers declare it"` | Two controllers own the same `/pkg.Service/Method` on the native port |
| `"authenticate names no strategy"` | `authenticate` set without `strategies` |
| `limits.maxMessageSize` or `native.*` | Out-of-[range](/guides/core-concepts/grpc/configuration) value or non-boolean `use` |
| Missing module | Install `@connectrpc/connect` (and `@connectrpc/connect-node` for native) |
| `"needs @connectrpc/connect-node"` | Custom `module` lacks `module.node` with `native.use: true` |
