import { RequestMethod, type INestApplication, type Type } from '@nestjs/common';
import { GUARDS_METADATA, METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants.js';
import { ModulesContainer, Reflector } from '@nestjs/core';
import { IS_PUBLIC_KEY } from '../../src/modules/auth/auth.decorators.js';

export interface Route {
  key: string;
  method: string;
  path: string;
  isPublic: boolean;
  /** يقرأ metadata المسار (المعالج أولاً ثم الـ controller)، كما يفعل Reflector في الحراس. */
  metadata: <T>(key: string) => T | undefined;
  /** الحراس المسجلة بـ @UseGuards على المعالج أو الـ controller. */
  guards: unknown[];
}

function joinPath(...parts: Array<string | undefined>): string {
  return `/${parts
    .flatMap((part) => (part ?? '').split('/'))
    .filter((segment) => segment.length > 0)
    .join('/')}`;
}

/** كل مسارات controllers المسجلة في التطبيق الفعلي (من metadata الخاصة بـ Nest). */
export function collectRoutes(app: INestApplication): Route[] {
  const reflector = app.get(Reflector);
  const routes: Route[] = [];
  for (const module of app.get(ModulesContainer).values()) {
    for (const wrapper of module.controllers.values()) {
      const controller = wrapper.metatype as Type | null;
      if (!controller) continue;
      const basePath = Reflect.getMetadata(PATH_METADATA, controller) as string | undefined;
      const prototype = controller.prototype as Record<string, unknown>;
      for (const name of Object.getOwnPropertyNames(prototype)) {
        const handler = prototype[name];
        if (name === 'constructor' || typeof handler !== 'function') continue;
        const methodPath = Reflect.getMetadata(PATH_METADATA, handler) as string | undefined;
        if (methodPath === undefined) continue;
        const method =
          RequestMethod[Reflect.getMetadata(METHOD_METADATA, handler) as number] ?? 'UNKNOWN';
        const path = joinPath('api', basePath, methodPath);
        const metadata = <T>(key: string): T | undefined =>
          reflector.getAllAndOverride<T | undefined>(key, [handler, controller]);
        const guards = [
          ...((Reflect.getMetadata(GUARDS_METADATA, controller) as unknown[] | undefined) ?? []),
          ...((Reflect.getMetadata(GUARDS_METADATA, handler) as unknown[] | undefined) ?? []),
        ];
        routes.push({
          key: `${method} ${path}`,
          method,
          path,
          isPublic: metadata<boolean>(IS_PUBLIC_KEY) === true,
          metadata,
          guards,
        });
      }
    }
  }
  return routes.sort((x, y) => x.key.localeCompare(y.key));
}

/** يملأ معاملات المسار بمعرف UUID صالح لا وجود له. */
export function concretePath(route: Route): string {
  return route.path.replace(/:[^/]+/g, '00000000-0000-4000-8000-000000000000');
}
