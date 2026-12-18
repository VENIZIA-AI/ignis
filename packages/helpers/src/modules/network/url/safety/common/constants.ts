import { DurationUnits, type IDuration } from '#src/common/constants/duration';
import { SizeUnits, type ISize } from '#src/common/constants/size';

/** The only schemes a guarded fetch will speak. `file:` and `gopher:` are the classic SSRF pivots. */
export class URLSchemes {
  static readonly HTTP = 'http:';
  static readonly HTTPS = 'https:';
}

/** The values `IURLSafetyPolicy` uses for a field the caller leaves unset; each is the safe choice. */
export class URLSafetyDefaults {
  static readonly ALLOWED_SCHEMES: string[] = [URLSchemes.HTTPS];
  static readonly ALLOW_PRIVATE_ADDRESS = false;
  static readonly MAX_REDIRECTS = 3;
  static readonly TIMEOUT: IDuration = { value: 10, unit: DurationUnits.SECOND };
  static readonly MAX_SIZE: ISize = { value: 10, unit: SizeUnits.MEGABYTE };
}
