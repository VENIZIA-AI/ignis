---
title: JSX/HTML Utility - Full Reference
description: Complete reference for OpenAPIResponse HTML helpers, JSX types, and Hono JSX component patterns
difficulty: beginner
---

# JSX/HTML Utility - Full Reference

Reference for `OpenAPIResponse.htmlContent()`, `OpenAPIResponse.html()`, JSX type exports, and Hono JSX patterns. For a quick introduction, see the [JSX/HTML overview](/references/utilities/jsx).

For `BaseRESTController.defineJSXRoute()` and `getJSXRouteConfigs()` mechanics, see [Route Definitions](/references/base/controllers/route-definitions#definejsxroute-opts).

## `OpenAPIResponse.htmlContent()`

Builds an OpenAPI content object for a `text/html` body:

```typescript
{
  description: opts.description,
  content: {
    'text/html': {
      schema: z.string().openapi({
        description: 'HTML content',
        example: '<!DOCTYPE html><html><head><title>Page</title></head><body>...</body></html>',
      }),
    },
  },
  required: opts.required ?? false,
}
```

| Parameter | Type | Default | Description |
| --- | --- | --- | --- |
| `description` | `string` | required | Description shown in the generated OpenAPI document. |
| `required` | `boolean` | `false` | Whether the HTML content is required. |

## `OpenAPIResponse.html()`

Builds a full OpenAPI responses map: a `200` `text/html` entry (via `OpenAPIResponse.htmlContent`) plus JSON `4XX` and `5XX` error entries (via `OpenAPIResponse.errors()`, referencing `ErrorResponse`).

| Parameter | Type | Default | Description |
| --- | --- | --- | --- |
| `description` | `string` | required | Description of the `200` HTML response. |
| `required` | `boolean` | `false` | Whether the HTML content is required. |

```tsx
import { OpenAPIResponse } from '@venizia/ignis';

this.defineRoute({
  configs: {
    path: '/dashboard',
    method: 'get',
    responses: OpenAPIResponse.html({ description: 'Dashboard HTML page' }),
  },
  handler: (context) => {
    return context.html(<h1>Dashboard</h1>);
  },
});
```

## JSX Setup

### `tsconfig.json`

Configure TypeScript to compile `.tsx` files against Hono's JSX runtime:

```json
{
  "compilerOptions": {
    "jsx": "react-jsx",
    "jsxImportSource": "hono/jsx"
  }
}
```

### Component Types

`Child`, `FC`, and `PropsWithChildren` are re-exported from `hono/jsx` at the root of `@venizia/ignis-helpers`. They are intentionally excluded from `@venizia/ignis-helpers/common`, because `hono` is an optional peer and `hono/jsx` pulls DOM-dependent JSX intrinsics into the type graph.

```typescript
import type { Child, FC, PropsWithChildren } from '@venizia/ignis-helpers';
```

### No Separate Renderer

IGNIS registers no `jsxRenderer` middleware and no template engine. A handler builds a JSX tree and calls Hono's `context.html()`, which renders the tree to an HTML string.

## Component Patterns

### Layout Composition

```tsx
import type { FC, PropsWithChildren } from '@venizia/ignis-helpers';

interface MainLayoutProps {
  title: string;
  description?: string;
}

export const MainLayout: FC<PropsWithChildren<MainLayoutProps>> = ({
  title,
  description,
  children,
}) => {
  return (
    <html lang="en">
      <head>
        <meta charSet="UTF-8" />
        <title>{title}</title>
        {description && <meta name="description" content={description} />}
      </head>
      <body>
        <main>{children}</main>
      </body>
    </html>
  );
};

interface HomePageProps {
  timestamp?: string;
}

export const HomePage: FC<HomePageProps> = ({ timestamp }) => {
  return (
    <MainLayout title="Home" description="Welcome to IGNIS">
      <h1>Welcome to IGNIS!</h1>
      {timestamp && <p>Page rendered at: {timestamp}</p>}
    </MainLayout>
  );
};
```

### Wiring Pages into a Controller

```tsx
import type { IControllerOptions, TValueOrPromise } from '@venizia/ignis';
import { BaseRESTController, controller, OpenAPIResponse } from '@venizia/ignis';
import { HTTP } from '@venizia/ignis-helpers';
import { HomePage } from './views/pages/home.page';

@controller({ path: '/' })
export class ViewController extends BaseRESTController {
  constructor(opts: IControllerOptions) {
    super({ ...opts, scope: ViewController.name, path: '/' });
  }

  override binding(): TValueOrPromise<void> {
    this.defineJSXRoute({
      configs: {
        path: '/',
        method: 'get',
        description: 'Home page rendered with JSX',
        tags: ['Views'],
        responses: {
          [HTTP.ResultCodes.RS_2.Ok]: OpenAPIResponse.htmlContent({
            description: 'Home page HTML',
          }),
        },
      },
      handler: (context) => {
        const timestamp = new Date().toISOString();

        return context.html(<HomePage timestamp={timestamp} />);
      },
    });
  }
}
```

### Raw HTML with `dangerouslySetInnerHTML`

> [!WARNING] XSS risk with raw HTML
> `dangerouslySetInnerHTML` bypasses Hono JSX's automatic HTML escaping. Pass only trusted HTML (for example, a stored template or sanitized markdown), never unsanitized user input.

```tsx
import { z } from '@hono/zod-openapi';
import type { IAuthRouteConfig, TContextOf } from '@venizia/ignis';
import { OpenAPIResponse } from '@venizia/ignis';

const TemplateRoutes = {
  PREVIEW: {
    path: '/templates/{templateId}',
    method: 'get',
    request: { params: z.object({ templateId: z.string() }) },
    responses: OpenAPIResponse.html({ description: 'Email preview' }),
  } satisfies IAuthRouteConfig,
};

async previewTemplate(context: TContextOf<typeof TemplateRoutes.PREVIEW>) {
  const { templateId } = context.req.valid('param');
  const template = await this.emailService.getTemplate(templateId);

  return context.html(
    <html>
      <head>
        <title>Email Preview: {template.subject}</title>
      </head>
      <body>
        <div dangerouslySetInnerHTML={{ __html: template.html }} />
      </body>
    </html>,
  );
}
```

## Comparison with JSON Helpers

### `OpenAPIResponse.htmlContent` vs `OpenAPIResponse.jsonContent`

| Aspect | `OpenAPIResponse.htmlContent()` | `OpenAPIResponse.jsonContent()` |
| --- | --- | --- |
| Content type | `text/html` | `application/json` |
| Schema | `z.string()` | Caller-supplied Zod schema |
| Use case | HTML pages, JSX rendering | API responses, structured data |

### `OpenAPIResponse.html` vs `OpenAPIResponse.json`

| Aspect | `OpenAPIResponse.html()` | `OpenAPIResponse.json()` |
| --- | --- | --- |
| Success type | `text/html` (`200`) | `application/json` (`200`) |
| Error type | `application/json` (`4XX`, `5XX`) | `application/json` (`4XX`, `5XX`) |
| Use case | Server-rendered web pages | REST APIs |

## Route Definition Choices

| Approach | When to use |
| --- | --- |
| `this.defineJSXRoute({ configs, handler })` | Default choice; merges `OpenAPIResponse.html({ description: 'HTML page' })` under your `responses`. |
| `this.defineRoute({ configs: { responses: OpenAPIResponse.html({ description }) }, handler })` | When you build the full `responses` object yourself. |
| `this.bindRoute({ configs }).to({ handler })` | Fluent two-step registration using the same `configs` shape. |

`defineJSXRoute` merges your `responses` over the default with `Object.assign`, so a status you declare (typically `200`) replaces the default entry with the same key. Auth middleware, tags and security go through the same `getRouteConfigs` as `defineRoute`, and the handler runs unchanged. See [Route Definitions](/references/base/controllers/route-definitions#definejsxroute-opts) for the options.

## See Also

- [JSX/HTML Overview](/references/utilities/jsx) - Quick start and common tasks.
- [Schema Utility](./schema.md) - `OpenAPIResponse.jsonContent`, `OpenAPIResponse.json`, and `OpenAPIResponse.errors`.
- [Route Definitions](/references/base/controllers/route-definitions#definejsxroute-opts) - Full REST route mechanics.
- [Hono JSX Documentation](https://hono.dev/docs/guides/jsx) - External framework guide.
