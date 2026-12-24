---
title: JSX/HTML Utility
description: Render server-side HTML pages with Hono JSX and document them for OpenAPI
difficulty: beginner
---

# JSX/HTML Utility

IGNIS renders HTML server-side with Hono's built-in JSX runtime. No separate renderer middleware is registered; handlers return `context.html(<Component />)`.

## Setup

Set Hono as the JSX import source in `tsconfig.json`:

```json
{
  "compilerOptions": {
    "jsx": "react-jsx",
    "jsxImportSource": "hono/jsx"
  }
}
```

Import `Child`, `FC`, and `PropsWithChildren` from `@venizia/ignis-helpers`, not `@venizia/ignis-helpers/common`. The `/common` subpath excludes `hono/jsx` because `hono` is an optional peer whose JSX intrinsics pull in DOM types.

## Example

```tsx
import type { TValueOrPromise } from '@venizia/ignis';
import { BaseRESTController, controller, OpenAPIResponse } from '@venizia/ignis';
import type { FC, PropsWithChildren } from '@venizia/ignis-helpers';
import { HTTP } from '@venizia/ignis-helpers';

const MainLayout: FC<PropsWithChildren<{ title: string }>> = ({ title, children }) => {
  return (
    <html lang="en">
      <head>
        <title>{title}</title>
      </head>
      <body>{children}</body>
    </html>
  );
};

@controller({ path: '/' })
export class ViewController extends BaseRESTController {
  constructor() {
    super({ scope: ViewController.name });
  }

  override binding(): TValueOrPromise<void> {
    this.defineJSXRoute({
      configs: {
        path: '/',
        method: HTTP.Methods.GET,
        responses: {
          [HTTP.ResultCodes.RS_2.Ok]: OpenAPIResponse.htmlContent({
            description: 'Home page HTML',
          }),
        },
      },
      handler: (context) => {
        return context.html(
          <MainLayout title="Home">
            <h1>Welcome to IGNIS</h1>
          </MainLayout>,
        );
      },
    });
  }
}
```

JSX routes accept the same `authenticate` and `authorize` options as JSON routes. `defineJSXRoute` merges `OpenAPIResponse.html({ description: 'HTML page' })` underneath your `responses`, so a `200` entry you declare overrides the default.

`OpenAPIResponse.htmlContent()` describes one `text/html` response. `OpenAPIResponse.html()` returns the whole map: `200` as `text/html`, plus JSON `4XX` and `5XX` entries. Both take `{ description, required? }`; see [Schema Utility](./schema.md#openapiresponse). With `defineRoute` instead of `defineJSXRoute`, only the `responses` you pass are used.

> [!WARNING] XSS risk with raw HTML
> `dangerouslySetInnerHTML` bypasses Hono JSX's automatic HTML escaping. Pass only trusted HTML (such as a stored template or sanitized output), never unsanitized user input.

## See also

- [Schema Utility](./schema.md) - JSON OpenAPI response builders.
- [Route Definitions](/references/base/controllers/route-definitions#definejsxroute-opts) - Full `defineJSXRoute` mechanics.
