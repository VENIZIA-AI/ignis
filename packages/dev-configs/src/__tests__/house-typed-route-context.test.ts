import { describe, expect, test } from 'bun:test';
import { TypedRouteContextRule } from '../linters/house';
import { LintFixture } from './support/lint-fixture';

const NAME = TypedRouteContextRule.NAME;

/** The id of the message a finding carries. */
const idOf = (message: string): string => {
  if (message.startsWith('Declared as')) {
    return 'wideConfig';
  }

  if (message.includes('remove the type argument')) {
    return 'typedValid';
  }

  if (message.includes('not `TRouteContext`')) {
    return 'handTyped';
  }

  return message.includes('passes its context') ? 'forwarded' : 'otherRoute';
};

const CODES = {
  wide: `
        const a: IAuthRouteConfig = { path: '/' };
        const b: Omit<IAuthRouteConfig, 'method'> = { path: '/' };
        const c: Record<string, IAuthRouteConfig> = { d: { path: '/' } };
        class Routes { static readonly E: IAuthRouteConfig = { path: '/' }; }
        const f: Record<string, IAuthRouteConfig> = { g: { path: '/' } } as const;
      `,
  asWide: `
        const a = { path: '/' } as IAuthRouteConfig;
        const b = { c: { path: '/' } } as Record<string, IAuthRouteConfig>;
        const d = { e: { path: '/' } as IAuthRouteConfig };
        class Routes { static readonly F = { path: '/' } as IAuthRouteConfig; }
        const g: Readonly<Record<string, IAuthRouteConfig>> = { h: { path: '/' } };
        const i: IAuthRouteConfig = { path: '/' } as IAuthRouteConfig;
      `,
  emptyObject: 'const routes: Record<string, IAuthRouteConfig> = {};',
  satisfies: `
        const a = { path: '/' } satisfies IAuthRouteConfig;
        const b: IAuthRouteConfig = build();
        const c = (config: IAuthRouteConfig = { path: '/' }) => config;
      `,
  typedValid: `
        const a = (context: TContextOf<typeof A>) => context.req.valid<B>('json');
        const b = (opts: { context: TContextOf<typeof A> }) => opts.context.req.valid<B>('json');
        const c = (opts: { context: TContextOf<typeof A> }) => {
          const { context } = opts;
          return context.req.valid<B>('json');
        };
        const d = ({ context }: { context: TContextOf<typeof A> }) => context.req.valid<B>('json');
      `,
  unannotated: `
        this.defineRoute({ configs: A, handler: (context) => context.req.valid<B>('json') });
        this.defineJSXRoute({ configs: A, handler: (c) => c.req.valid<B>('query') });
        this.bindRoute({ configs: A }).to({ handler: (context) => context.req.valid<B>('json') });
      `,
  validLeftAlone: `
        const a = (context: TRouteContext) => context.req.valid<B>('json');
        const b = (context: TContextOf<typeof A>) => context.req.valid('json');
        const c = (context: TContextOf<typeof A>) => (context: TContext) => context.req.valid<B>('json');
        other.define({ handler: (context) => context.req.valid<B>('json') });
      `,
  otherRoute: `
        class C {
          @post({ configs: Routes.CREATE })
          create(context: TContextOf<typeof Routes.UPDATE>) {}
        }
      `,
  sameRoute: `
        class C {
          @post({ configs: Routes.CREATE })
          create(context: TContextOf<typeof Routes.CREATE>) {}
          @get({ configs: Routes['FIND'] })
          find(context: TContextOf<(typeof Routes)['FIND']>) {}
          @del({ configs: { path: '/' } })
          remove(context: TContextOf<typeof Routes.REMOVE>) {}
        }
      `,
  handTyped: `
        class C {
          @post({ configs: Routes.CREATE })
          create(context: TRouteContext<Env, Body>) {}
          @get({ configs: Routes.FIND })
          find(opts: { context: TRouteContext }) {}
          @put({ configs: Routes.UPDATE })
          update({ context }: { context: TRouteContext }) {}
        }
      `,
  handTypedOne: 'class C { @post({ configs: Routes.CREATE }) create(context: TRouteContext) {} }',
  handTypedMixed: `
        class C {
          @get({ configs: Routes.A })
          @get({ configs: { path: '/' } })
          both(context: TRouteContext) {}
          @get({ configs: { path: '/' } })
          @get({ configs: Routes.A })
          reversed(context: TRouteContext) {}
        }
      `,
  handTypedLeftAlone: `
        class C {
          @post({ configs: Routes.CREATE })
          create(context: TContextOf<typeof Routes.CREATE>) {}
          @del({ configs: { path: '/' } })
          remove(context: TRouteContext) {}
          @get({ configs: Routes.A })
          @get({ configs: Routes.B })
          both(context: TRouteContext) {}
          plain(context: TRouteContext) {}
          @put({ configs: Routes.UPDATE })
          update(context: MyContext) {}
        }
      `,
  forwarded: `
        class C {
          binding() {
            this.defineRoute({ configs: Routes.A, handler: (context) => this.runB({ context }) });
            this.bindRoute({ configs: Routes.A }).to({
              handler: async (context) => {
                return await this.runB({ context: context });
              },
            });
          }
          private runB(opts: { context: TContextOf<typeof Routes.B> }) {}
        }
      `,
  forwardedLeftAlone: `
        class C {
          binding() {
            this.defineRoute({ configs: Routes.A, handler: (context) => this.runA({ context }) });
            this.defineRoute({ configs: Routes.A, handler: (context) => this.elsewhere(context) });
            this.defineRoute({ configs: Routes.A, handler: (context) => this.runB(context.req) });
          }
          private runA(opts: { context: TContextOf<typeof Routes.A> }) {}
          private runB(request: unknown) {}
        }
      `,
};

const result = LintFixture.named({
  codes: CODES,
  rules: { [NAME]: TypedRouteContextRule.build() },
  isolated: true,
});

const ids = (name: keyof typeof CODES) => {
  return result(name)
    .findings.filter((finding) => {
      return finding.rule === NAME;
    })
    .map((finding) => {
      return idOf(finding.message);
    });
};

describe('typed-route-context: a config declared wide', () => {
  test('a variable, an Omit, a Record and a class property are reported', () => {
    expect(ids('wide')).toEqual([
      'wideConfig',
      'wideConfig',
      'wideConfig',
      'wideConfig',
      'wideConfig',
    ]);
  });

  test('an `as` of a wide type and a Readonly one are reported once each', () => {
    expect(ids('asWide')).toEqual(
      Array.from({ length: 6 }, () => {
        return 'wideConfig';
      }),
    );
  });

  test('an empty object filled later is left alone', () => {
    expect(ids('emptyObject')).toEqual([]);
  });

  test('satisfies, a parameter and a value that is not an object literal are left alone', () => {
    expect(ids('satisfies')).toEqual([]);
  });
});

describe('typed-route-context: valid() with a type argument', () => {
  test('is reported on an annotated context, in its options and after a destructuring', () => {
    expect(ids('typedValid')).toEqual(['typedValid', 'typedValid', 'typedValid', 'typedValid']);
  });

  test('is reported in an unannotated defineRoute, defineJSXRoute and bindRoute handler', () => {
    expect(ids('unannotated')).toEqual(['typedValid', 'typedValid', 'typedValid']);
  });

  test('is left alone on a context that is not typed from a route, and without a type argument', () => {
    expect(ids('validLeftAlone')).toEqual([]);
  });
});

describe('typed-route-context: a context typed by hand', () => {
  test('a decorated method with a TRouteContext, alone or in its options, is reported', () => {
    expect(ids('handTyped')).toEqual(['handTyped', 'handTyped', 'handTyped']);
  });

  test('the message names the config', () => {
    const [finding] = result('handTypedOne').findings.filter((found) => {
      return found.rule === NAME;
    });

    expect(finding?.message).toContain('TContextOf<typeof Routes.CREATE>');
  });

  test('a method with one decorated config and one inline config serves two routes and is left alone', () => {
    expect(ids('handTypedMixed')).toEqual([]);
  });

  test('a typed context, an inline config, two routes, no decorator and an alias are left alone', () => {
    expect(ids('handTypedLeftAlone')).toEqual([]);
  });
});

describe('typed-route-context: another route', () => {
  test('a decorated method typed from another config is reported', () => {
    expect(ids('otherRoute')).toEqual(['otherRoute']);
  });

  test('the same config, written dotted or indexed, and an inline config are left alone', () => {
    expect(ids('sameRoute')).toEqual([]);
  });

  test('a handler forwarding to a method of another route is reported, defineRoute and bindRoute alike', () => {
    expect(ids('forwarded')).toEqual(['forwarded', 'forwarded']);
  });

  test('a forward to the method of its own route, or to a method elsewhere, is left alone', () => {
    expect(ids('forwardedLeftAlone')).toEqual([]);
  });
});

describe('typed-route-context: the presets', () => {
  test('both presets turn it on as an error', () => {
    for (const preset of ['base', 'react'] as const) {
      const file = 'src/controller.ts';
      const run = LintFixture.run({
        files: { [file]: "const a: IAuthRouteConfig = { path: '/' };\n" },
        preset,
      });
      const levels = (run.findings[file] ?? [])
        .filter((finding) => {
          return finding.rule === NAME;
        })
        .map((finding) => {
          return finding.severity;
        });

      expect(levels, preset).toEqual(['error']);
    }
  });
});
