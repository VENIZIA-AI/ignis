import { DurationMultipliers, DurationUnits, type TNullable } from '@venizia/ignis-helpers/common';
import { BaseHelper, getError } from '@venizia/ignis-helpers/core';
import {
  AuthorizationErrors,
  type IAuthorizationUser,
  type ICasbinEnforcerCachedRedis,
} from '@venizia/ignis-kernel';

/** Computes a user's policy lines on a cache miss - CasbinAuthorizationEnforcer wires this to its isolated-enforcer extraction (PolicyLineCodec.extractUserLines). */
export type TPolicyLineLoader = (opts: { user: IAuthorizationUser }) => Promise<string[]>;

interface IPolicyLineEntry {
  generation: TNullable<string>;
  lines: string[];
}

/**
 * Per-user redis cache of casbin policy lines. Owns the cache key, the TTL, and concurrent-miss
 * de-duplication so N simultaneous misses for the same user collapse onto one extraction.
 */
export class UserPolicyLineCache extends BaseHelper {
  private static readonly GENERATION_SUFFIX = ':generation';

  private readonly cached: ICasbinEnforcerCachedRedis & { use: true };
  private readonly loadLines: TPolicyLineLoader;

  // cacheKey -> in-progress line-fetch; concurrent misses for the same user share one extraction instead of all hitting the DB (see fetch()).
  private readonly pendingLineFetches = new Map<string, Promise<string[]>>();

  constructor(opts: {
    cached: ICasbinEnforcerCachedRedis & { use: true };
    loadLines: TPolicyLineLoader;
  }) {
    super({ scope: UserPolicyLineCache.name });
    this.cached = opts.cached;
    this.loadLines = opts.loadLines;
  }

  /**
   * Fetch the user's lines, collapsing concurrent misses per key and generation onto one extraction.
   * The generation is read BEFORE the database, so lines read before an invalidate carry the old one
   * and are never served after it, whichever process wrote them.
   */
  async fetch(opts: { user: IAuthorizationUser }): Promise<string[]> {
    const cacheKey = await this.resolveCacheKey({ user: opts.user });

    // Monotonic, and taken before the mark is read: see writeLines.
    const startedAt = performance.now();

    // Read together: a mark and an entry from either side of an invalidate do not match, or the request began before it ended.
    const [generation, raw] = await Promise.all([
      this.readGeneration({ cacheKey }),
      this.cached.options.connection.get({ key: cacheKey }),
    ]);

    // Cache hit - Redis owns expiry (PX on write). An entry that does not decode, or that was built in another generation, is refetched.
    if (raw) {
      const lines = this.parseLines({ raw, cacheKey, generation });

      if (lines) {
        return lines;
      }
    }

    const pendingKey = JSON.stringify([cacheKey, generation]);
    const existing = this.pendingLineFetches.get(pendingKey);

    if (existing) {
      return existing;
    }

    const task = async () => {
      const lines = await this.loadLines({ user: opts.user });
      await this.writeLines({ cacheKey, generation, lines, startedAt });

      return lines;
    };

    const promise = task().finally(() => {
      this.pendingLineFetches.delete(pendingKey);
    });

    this.pendingLineFetches.set(pendingKey, promise);

    return promise;
  }

  /** Start a new generation, then drop the user's cached entry. */
  async invalidate(opts: {
    user: IAuthorizationUser;
  }): Promise<{ cacheKey: string; invalidatedKeys: number }> {
    const cacheKey = await this.resolveCacheKey({ user: opts.user });
    await this.startGeneration({ cacheKey });
    const invalidatedKeys = await this.cached.options.connection.del({ keys: [cacheKey] });

    return { cacheKey, invalidatedKeys };
  }

  /** Invalidate, then recompute the user's cached entry via `loadLines` - an isolated extraction (never a pooled serving enforcer), so a concurrent request cannot make the cache hold another user's lines. */
  async rebuild(opts: {
    user: IAuthorizationUser;
  }): Promise<{ cacheKey: string; lines: string[] }> {
    const { cacheKey } = await this.invalidate(opts);
    const startedAt = performance.now();
    // eslint-disable-next-line @venizia/prefer-promise-all -- reads the mark invalidate just wrote
    const generation = await this.readGeneration({ cacheKey });

    // eslint-disable-next-line @venizia/prefer-promise-all -- the mark is read before the database
    const lines = await this.loadLines({ user: opts.user });
    await this.writeLines({ cacheKey, generation, lines, startedAt });

    return { cacheKey, lines };
  }

  private readGeneration(opts: { cacheKey: string }): Promise<TNullable<string>> {
    return this.cached.options.connection.get({
      key: opts.cacheKey + UserPolicyLineCache.GENERATION_SUFFIX,
    });
  }

  private entryMilliseconds(): number {
    return DurationMultipliers.requireMilliseconds({
      duration: this.cached.options.expiresIn,
      name: 'cached.options.expiresIn',
    });
  }

  /** The mark lives twice as long as an entry, so it outlasts one written late by a read that began before it. */
  private async startGeneration(opts: { cacheKey: string }): Promise<void> {
    const { connection } = this.cached.options;
    const entryMs = this.entryMilliseconds();

    await connection.set({
      key: opts.cacheKey + UserPolicyLineCache.GENERATION_SUFFIX,
      value: crypto.randomUUID(),
      options: { expiresIn: { value: entryMs * 2, unit: DurationUnits.MILLISECOND } },
    });
  }

  /** Compute the user's cache key and reject an empty result - consistent with the read path. */
  private async resolveCacheKey(opts: { user: IAuthorizationUser }): Promise<string> {
    const cacheKey = await this.cached.options.keyFn({ user: opts.user });

    if (!cacheKey) {
      throw getError({
        error: AuthorizationErrors.CACHE_KEY_INVALID,
        message: '[UserPolicyLineCache] keyFn returned an empty cache key.',
      });
    }

    return cacheKey;
  }

  /**
   * Single source of truth for the cache encoding: a bare array until the first invalidate, then the lines with their generation.
   * A load that took an entry's lifetime is not written: the mark of an invalidate made meanwhile can expire before this entry would.
   */
  private async writeLines(opts: {
    cacheKey: string;
    generation: TNullable<string>;
    lines: string[];
    startedAt: number;
  }): Promise<void> {
    const { cacheKey, generation, lines, startedAt } = opts;

    if (performance.now() - startedAt >= this.entryMilliseconds()) {
      return;
    }

    await this.cached.options.connection.set({
      key: cacheKey,
      value: generation === null ? lines : { generation, lines },
      options: { expiresIn: this.cached.options.expiresIn },
    });
  }

  /** A bare array has no generation; any other shape than the two `writeLines` produces throws. */
  private toEntry(opts: { parsed: unknown }): IPolicyLineEntry {
    const { parsed } = opts;

    if (this.isLines(parsed)) {
      return { generation: null, lines: parsed };
    }

    if (
      typeof parsed === 'object' &&
      parsed !== null &&
      'generation' in parsed &&
      'lines' in parsed &&
      typeof parsed.generation === 'string' &&
      this.isLines(parsed.lines)
    ) {
      return { generation: parsed.generation, lines: parsed.lines };
    }

    throw getError({
      message: '[UserPolicyLineCache] Cached payload is not an array of policy lines.',
    });
  }

  private isLines(value: unknown): value is string[] {
    return (
      Array.isArray(value) &&
      value.every((line) => {
        return typeof line === 'string';
      })
    );
  }

  /** Decode cached policy lines; null when they are of another generation or corrupted, so the caller refetches. */
  private parseLines(opts: {
    raw: string;
    cacheKey: string;
    generation: TNullable<string>;
  }): TNullable<string[]> {
    try {
      const entry = this.toEntry({ parsed: JSON.parse(opts.raw) });

      return entry.generation === opts.generation ? entry.lines : null;
    } catch (error) {
      this.logger
        .for(this.parseLines.name)
        .warn('Discarding corrupted authz cache entry | key: %s | error: %s', opts.cacheKey, error);

      return null;
    }
  }
}
