/**
 * A feature that is on or off. `{ use: false }` is the whole off state; `{ use: true, ... }` carries
 * the options. One shape for every switch, so an option is never read from a feature that is off.
 * Shared by components and controllers.
 */
export type TToggle<Options extends object = Record<never, never>> =
  | { use: false }
  | ({ use: true } & Options);
