import type { TBunServerInstance } from '#src/applications/index';
import type { OpenAPIHono } from '@hono/zod-openapi';
import { HTTP } from '@venizia/ignis-helpers/common';
import { UUIDHelper } from '@venizia/ignis-helpers/core';

export class WebSocketBunHandler {
  static createFetchHandler(opts: {
    wsPath: string;
    honoServer: OpenAPIHono;
  }): (req: Request, server: TBunServerInstance) => Promise<Response | undefined> {
    const { wsPath, honoServer } = opts;

    return async (req: Request, server: TBunServerInstance): Promise<Response | undefined> => {
      const url = new URL(req.url);
      const isWebSocketUpgrade =
        url.pathname === wsPath && req.headers.get('upgrade')?.toLowerCase() === 'websocket';

      if (!isWebSocketUpgrade) {
        return honoServer.fetch(req, server);
      }

      // Accept connection - authentication happens post-connect via 'authenticate' event
      const isUpgraded = server.upgrade(req, {
        data: {
          clientId: UUIDHelper.getInstance().v4(),
        },
      });

      if (!isUpgraded) {
        return new Response('WebSocket upgrade failed', {
          status: HTTP.ResultCodes.RS_5.InternalServerError,
        });
      }

      return undefined;
    };
  }
}
