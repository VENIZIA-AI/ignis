---
title: JSX/HTML Utility
description: Render server-side HTML pages with Hono JSX and document them for OpenAPI
difficulty: beginner
---

# JSX/HTML Utility

IGNIS renders HTML pages server-side with Hono's built-in JSX support, and documents those routes for OpenAPI with `OpenAPIResponse.htmlContent()` and `OpenAPIResponse.html()`.

## Quick Example

```tsx
import type { IControllerOptions } from '@venizia/ignis';
import { BaseRESTController, controller, OpenAPIResponse } from '@venizia/ignis';
import { HTTP } from '@venizia/ignis-helpers';

@controller({ path: '/' })
export class ViewController extends BaseRESTController {
  constructor(opts: IControllerOptions) {
    super({ ...opts, scope: ViewController.name, path: '/' });
  }

  override binding() {
    this.defineJSXRoute({
      configs: {
        path: '/',
        method: 'get',
        responses: {
          [HTTP.ResultCodes.RS_2.Ok]: OpenAPIResponse.htmlContent({ description: 'Home page HTML' }),
        },
      },
      handler: (context) => {
        return context.html(<h1>Welcome to IGNIS</h1>);
      },
    });
  }
}
```

No separate JSX renderer is registered: the handler builds a JSX tree and passes it to Hono's `context.html()`.

## How It Works

- **Hono JSX renders to HTML:** A handler returns `context.html(<Component />)`. Hono's built-in JSX runtime serializes the tree to an HTML string.
- **`defineJSXRoute` adds an HTML default:** It merges `OpenAPIResponse.html({ description: 'HTML page' })` underneath your `responses`. Passing your own `200` entry overrides the default description. See [Route Definitions](/references/base/controllers/route-definitions#definejsxroute-opts).
- **`OpenAPIResponse.htmlContent()` and `OpenAPIResponse.html()` document `text/html`:** `htmlContent()` builds one OpenAPI content object; `html()` wraps it into a `200` response plus JSON `4XX` and `5XX` error responses (`ErrorSchema`).
- **`tsconfig.json` setup:** Compiling `.tsx` files with Hono JSX requires `"jsx": "react-jsx"` and `"jsxImportSource": "hono/jsx"`.

## Common Tasks

### Build a Reusable Layout

Import `FC` and `PropsWithChildren` (and `Child`) from `@venizia/ignis-helpers` root barrel (not `/common`, which stays free of `hono/jsx` types):

```tsx
import type { FC, PropsWithChildren } from '@venizia/ignis-helpers';

export const MainLayout: FC<PropsWithChildren<{ title: string }>> = ({ title, children }) => {
  return (
    <html>
      <head>
        <title>{title}</title>
      </head>
      <body>{children}</body>
    </html>
  );
};
```

### Pass Props to a Page Component

```tsx
import type { FC } from '@venizia/ignis-helpers';

interface HomePageProps {
  timestamp?: string;
}

export const HomePage: FC<HomePageProps> = ({ timestamp }) => {
  return (
    <MainLayout title="Home">
      <h1>Welcome</h1>
      {timestamp && <p>Rendered at {timestamp}</p>}
    </MainLayout>
  );
};
```

### Render Trusted Raw HTML

Use `dangerouslySetInnerHTML` only for HTML you already trust (such as a stored email template or sanitized markdown output). Never pass unsanitized user input.

```tsx
<div dangerouslySetInnerHTML={{ __html: template.html }} />
```

### Override the Response Description

```tsx
responses: {
  [HTTP.ResultCodes.RS_2.Ok]: OpenAPIResponse.htmlContent({ description: 'Dashboard HTML page' }),
},
```

### Guard a Page with Authentication

JSX routes accept the same `authenticate` and `authorize` options as JSON routes:

```tsx
this.defineJSXRoute({
  configs: {
    path: '/admin',
    method: 'get',
    authenticate: { strategies: ['jwt'] },
    responses: {
      [HTTP.ResultCodes.RS_2.Ok]: OpenAPIResponse.htmlContent({ description: 'Admin dashboard' }),
    },
  },
  handler: (context) => {
    return context.html(<AdminDashboard />);
  },
});
```

## See Also

- [JSX/HTML Full Reference](/references/utilities/jsx-reference) - Signatures, options tables, component patterns, and JSON comparison.
- [Schema Utility](./schema.md) - JSON counterparts (`OpenAPIResponse.jsonContent`, `OpenAPIResponse.json`).
- [Route Definitions](/references/base/controllers/route-definitions#definejsxroute-opts) - `defineJSXRoute` mechanics and auth configuration.
- [Hono JSX Documentation](https://hono.dev/docs/guides/jsx) - External framework guide.
