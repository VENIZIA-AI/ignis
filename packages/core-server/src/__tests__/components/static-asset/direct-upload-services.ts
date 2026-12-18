import type {
  TStaticAssetDirectUploadOptions,
  TStaticAssetEntry,
} from '#src/components/static-asset/common/index';
import type { TMetaLinkCompatibleSchema } from '#src/components/static-asset/models/index';
import { StaticAssetEntry } from '#src/components/static-asset/component/entry';

/** What the component does for an entry: builds the pair the controller runs. A test that calls `StaticAssetControllerFactory.build` directly passes the result in. */
export const buildDirectUploadServices = <Schema extends TMetaLinkCompatibleSchema>(opts: {
  key: string;
  entry: TStaticAssetEntry<Schema>;
}) => {
  const resolved = StaticAssetEntry.resolve(opts);

  return StaticAssetEntry.buildDirectUploadServices({ resolved }) ?? {};
};

/** The options of an entry that has direct upload, with validation left off unless a test turns it on. */
export type TDirectUploadOptions = Omit<TStaticAssetDirectUploadOptions, 'validation'> &
  Partial<Pick<TStaticAssetDirectUploadOptions, 'validation'>>;
