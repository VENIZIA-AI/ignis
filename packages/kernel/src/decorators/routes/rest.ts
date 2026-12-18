import { MetadataRegistry } from '#src/helpers/inversion/index';
import { HTTP } from '@venizia/ignis-helpers/common';
import type { IAuthRouteConfig } from '../../controllers/index.ts';
import { DroppedRouteDecorators } from './common.ts';

/** Generic route decorator. Registers route config in metadata registry. */
export const api = <RESTRouteConfigType extends IAuthRouteConfig>(opts: {
  configs: RESTRouteConfigType;
}) => {
  return function (
    target: object,
    propertyKey: string | symbol,
    _descriptor: PropertyDescriptor,
  ): void {
    if (!DroppedRouteDecorators.isLegacyCall({ decorator: 'api', propertyKey })) {
      return;
    }

    MetadataRegistry.getInstance().controllers.rest.addRoute({
      target,
      methodName: propertyKey,
      configs: opts.configs,
    });
  };
};

/** GET route decorator. Equivalent to @api but automatically sets method to 'get'. */
export const get = <RESTRouteConfigType extends Omit<IAuthRouteConfig, 'method'>>(opts: {
  configs: RESTRouteConfigType;
}) => {
  return api({
    configs: { ...opts.configs, method: HTTP.Methods.GET },
  });
};

/** POST route decorator. Equivalent to @api but automatically sets method to 'post'. */
export const post = <RESTRouteConfigType extends Omit<IAuthRouteConfig, 'method'>>(opts: {
  configs: RESTRouteConfigType;
}) => {
  return api({
    configs: { ...opts.configs, method: HTTP.Methods.POST },
  });
};

/** PUT route decorator. Equivalent to @api but automatically sets method to 'put'. */
export const put = <RESTRouteConfigType extends Omit<IAuthRouteConfig, 'method'>>(opts: {
  configs: RESTRouteConfigType;
}) => {
  return api({
    configs: { ...opts.configs, method: HTTP.Methods.PUT },
  });
};

/** PATCH route decorator. Equivalent to @api but automatically sets method to 'patch'. */
export const patch = <RESTRouteConfigType extends Omit<IAuthRouteConfig, 'method'>>(opts: {
  configs: RESTRouteConfigType;
}) => {
  return api({
    configs: { ...opts.configs, method: HTTP.Methods.PATCH },
  });
};

/** DELETE route decorator. Equivalent to @api but automatically sets method to 'delete'. */
export const del = <RESTRouteConfigType extends Omit<IAuthRouteConfig, 'method'>>(opts: {
  configs: RESTRouteConfigType;
}) => {
  return api({
    configs: { ...opts.configs, method: HTTP.Methods.DELETE },
  });
};
