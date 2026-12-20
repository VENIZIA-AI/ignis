import { AboutPage } from '#src/views/pages/about.page';
import { HomePage } from '#src/views/pages/home.page';
import { BaseRESTController, controller, OpenAPIResponse } from '@venizia/ignis';
import { HTTP, type TValueOrPromise } from '@venizia/ignis-helpers';

/** Server-rendered pages: each handler returns `context.html(<Page />)`. */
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
        responses: OpenAPIResponse.html({ description: 'Home page' }),
      },
      handler: (context) => {
        return context.html(<HomePage />);
      },
    });

    this.defineJSXRoute({
      configs: {
        path: '/about',
        method: HTTP.Methods.GET,
        responses: OpenAPIResponse.html({ description: 'About page' }),
      },
      handler: (context) => {
        return context.html(<AboutPage />);
      },
    });
  }
}
