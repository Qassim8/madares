import { type INestApplication, RequestMethod, type Type } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants.js';
import { ModulesContainer, Reflector } from '@nestjs/core';
import { CSRF_HEADER, CSRF_HEADER_VALUE, type ApiErrorBody } from '@school/shared';
import request from 'supertest';
import { IS_PUBLIC_KEY } from '../src/modules/auth/auth.decorators.js';
import { createTestApp } from './create-test-app.js';
import { serverOf, uniqueIp } from './support/auth.js';

/**
 * الحارس: كل نقطة نهاية محمية ما لم تحمل @Public()، وقائمة العامة مثبتة هنا.
 * إضافة نقطة عامة جديدة تفشل هذا الاختبار حتى يُحدَّث PUBLIC_ROUTES بقرار مكتوب.
 */
const PUBLIC_ROUTES = [
  'GET /api/health',
  'POST /api/auth/login',
  'POST /api/auth/password-reset-requests',
];

interface Route {
  key: string;
  method: string;
  path: string;
  isPublic: boolean;
}

function joinPath(...parts: Array<string | undefined>): string {
  return `/${parts
    .flatMap((part) => (part ?? '').split('/'))
    .filter((segment) => segment.length > 0)
    .join('/')}`;
}

/** كل مسارات controllers المسجلة في التطبيق الفعلي (من metadata الخاصة بـ Nest). */
function collectRoutes(app: INestApplication): Route[] {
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
        const isPublic =
          reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [handler, controller]) === true;
        routes.push({ key: `${method} ${path}`, method, path, isPublic });
      }
    }
  }
  return routes.sort((x, y) => x.key.localeCompare(y.key));
}

describe('تغطية المصادقة: لا نقطة نهاية بلا حماية', () => {
  let app: INestApplication;
  let routes: Route[];

  beforeAll(async () => {
    app = await createTestApp();
    routes = collectRoutes(app);
  });

  afterAll(async () => {
    await app.close();
  });

  it('يرى مسارات التطبيق فعلاً (ليس فحصاً فارغاً)', () => {
    expect(routes.map((r) => r.key)).toEqual(
      expect.arrayContaining([...PUBLIC_ROUTES, 'GET /api/auth/me', 'POST /api/auth/logout']),
    );
  });

  it('النقاط العامة (@Public) هي القائمة المعتمدة بالضبط', () => {
    expect(routes.filter((r) => r.isPublic).map((r) => r.key)).toEqual([...PUBLIC_ROUTES].sort());
  });

  it('كل نقطة غير عامة ترد 401 دون جلسة (الـ Guard العام مسجّل فعلاً)', async () => {
    const protectedRoutes = routes.filter((r) => !r.isPublic);
    expect(protectedRoutes.length).toBeGreaterThan(0);

    for (const route of protectedRoutes) {
      const path = route.path.replace(/:[^/]+/g, '00000000-0000-4000-8000-000000000000');
      const verb = route.method.toLowerCase() as 'get' | 'post' | 'put' | 'patch' | 'delete';
      const response = await request(serverOf(app))
        [verb](path)
        .set('X-Forwarded-For', uniqueIp())
        .set(CSRF_HEADER, CSRF_HEADER_VALUE)
        .send({});
      expect({ route: route.key, status: response.status }).toEqual({
        route: route.key,
        status: 401,
      });
      expect((response.body as ApiErrorBody).code).toBe('UNAUTHORIZED');
    }
  });
});
