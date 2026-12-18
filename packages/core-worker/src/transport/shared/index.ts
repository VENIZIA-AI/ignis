// `export * from './common'` would also publish five module-private names - `DEFAULT_CHANNEL_NAME`,
// `DEFAULT_TIMEOUT_MS`, `ChannelMessageTypes`, `TChannelMessage`, `IPendingRequest` - through
// `transport/index.ts`.
export { BFFRoles } from './common/constants';
export type { ISharedBFFTransportOptions, TBFFRole } from './common/types';
export { SharedBFFTransport } from './transport';
