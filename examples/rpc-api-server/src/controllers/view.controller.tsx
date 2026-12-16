import { AboutPage } from '@/views/pages/about.page';
import { HomePage } from '@/views/pages/home.page';
import { BaseRestController, controller, OpenApiResponses } from '@venizia/ignis';
import { HTTP, type TValueOrPromise } from '@venizia/ignis-helpers';

/** Server-rendered pages: each handler returns `context.html(<Page />)`. */
@controller({ path: '/' })
export class ViewController extends BaseRestController {
  constructor() {
    super({ scope: ViewController.name });
  }

  override binding(): TValueOrPromise<void> {
    this.defineJSXRoute({
      configs: {
        path: '/',
        method: HTTP.Methods.GET,
        responses: OpenApiResponses.htmlResponse({ description: 'Home page' }),
      },
      handler: (context) => {
        return context.html(<HomePage />);
      },
    });

    this.defineJSXRoute({
      configs: {
        path: '/about',
        method: HTTP.Methods.GET,
        responses: OpenApiResponses.htmlResponse({ description: 'About page' }),
      },
      handler: (context) => {
        return context.html(<AboutPage />);
      },
    });
  }
}
